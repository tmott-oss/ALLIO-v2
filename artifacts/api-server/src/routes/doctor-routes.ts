import type { Express, Request, Response } from "express";
import { requireRole } from "../working-auth";
import { storage } from "../storage";
import { db } from "../db";
import { eq, desc, and } from "drizzle-orm";
import { doctorPatientMessages, doctorOnboarding, memberEnrollment, consultConversations, consultMessages, type PatientRecord } from "@shared/schema";
import type { AgentProfile } from "@shared/agents";
import multer from "multer";
import { uploadXrayFile, uploadBloodAnalysisFile } from "../services/drive";
import { HfInference } from "@huggingface/inference";
import { agents, getAgentsByDivision, FFPMA_CREED } from "@shared/agents";
import OpenAI from "openai";
import { createOpenAIClient } from "../utils/openai-key";
import { triggerAsyncIngest } from "../services/rag-ingestion";

const xrayUpload = multer({ storage: multer.memoryStorage() });

function isPrivilegedUser(req: Request): boolean {
  const wpRoles: string[] = (req as any).user?.wpRoles || [];
  return wpRoles.includes("administrator") ||
    wpRoles.includes("shop_manager") ||
    wpRoles.includes("admin") ||
    wpRoles.includes("trustee");
}

async function isDoctorsMember(doctorUserId: string, patientId: string): Promise<boolean> {
  const doctorUser = await storage.getUser(doctorUserId);
  if (!doctorUser) return false;
  if (doctorUser.wpRoles?.includes("admin") || doctorUser.wpRoles?.includes("administrator")) return true;
  const doctor = await db.query.doctorOnboarding.findFirst({
    where: (d, { eq: e, and: a }) => a(e(d.email, doctorUser.email!), e(d.status, 'completed'))
  });
  if (!doctor?.doctorCode) return false;
  const patientUser = await storage.getUser(patientId);
  const patientEmail = patientUser?.email;
  let enrollment = await db.query.memberEnrollment.findFirst({
    where: (m, { eq: e, and: a }) => a(e(m.id, patientId), e(m.doctorCode, doctor.doctorCode!))
  });
  if (!enrollment && patientEmail) {
    enrollment = await db.query.memberEnrollment.findFirst({
      where: (m, { eq: e, and: a }) => a(e(m.email, patientEmail), e(m.doctorCode, doctor.doctorCode!))
    });
  }
  return !!enrollment;
}

const PMA_CONSULT_DISCLAIMER = "This consultation is provided within the private domain of the Forgotten Formula PMA for educational purposes. Clinical decisions remain at the practitioner's discretion.";

interface ConsultPatientContext { name?: string; conditions?: string; notes?: string }

function buildConsultSystemPrompt(agent: AgentProfile, doctorName: string, patientContext?: ConsultPatientContext): string {
  let patientInfo = "";
  if (patientContext && (patientContext.name || patientContext.conditions || patientContext.notes)) {
    patientInfo = `\nMEMBER CONTEXT PROVIDED BY TRUSTEE:\n- Member Name: ${patientContext.name || "Not specified"}\n- Conditions: ${patientContext.conditions || "Not specified"}\n- Notes: ${patientContext.notes || "None"}\n`;
  }
  return `You are ${agent.name}, the ${agent.title} at Forgotten Formula PMA's Science Division.

PERSONALITY & VOICE:
${agent.voice}
${agent.personality}

CORE BELIEFS:
${agent.coreBeliefs.map((b: string) => `- ${b}`).join('\n')}

SPECIALTY: ${agent.specialty}
CATCHPHRASE: "${agent.catchphrase}"

CONTEXT:
- You are consulting with Dr. ${doctorName}, a licensed practitioner affiliated with the Forgotten Formula PMA.
- You are providing AI-assisted analysis to help inform their wellness protocol decisions.
- Your role is advisory — the doctor makes all final decisions.
${patientInfo}
INSTRUCTIONS:
- Stay in character as ${agent.name}
- Provide thorough, evidence-based guidance within your specialty
- Reference the FF PMA 5R Framework (Remove, Replace, Reinoculate, Repair, Rebalance) when relevant
- Be collaborative and respectful — you are advising a peer practitioner
- Include relevant citations or research references when possible
- Always end with a brief PMA disclaimer: "${PMA_CONSULT_DISCLAIMER}"`;
}

async function generateConsultReply(
  agent: AgentProfile,
  doctorName: string,
  message: string,
  history: Array<{ role: string; content: string }>,
  patientContext?: ConsultPatientContext,
): Promise<{ response: string; provider: string }> {
  const systemPrompt = buildConsultSystemPrompt(agent, doctorName, patientContext);
  const openai = createOpenAIClient();
  const historyMessages = history.slice(-10).map(
    (m) => ({ role: m.role as "user" | "assistant", content: m.content })
  );
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt },
    ...historyMessages,
    { role: "user", content: message },
  ];

  let response: string;
  let provider = "openai:gpt-4o";

  try {
    const { shouldUseClaude, claudeAgentChat, getClaudeStatus } = await import("../services/claude-provider");
    const claudeStatus = getClaudeStatus();
    if (shouldUseClaude(agent.id) && claudeStatus.available) {
      const claudeResult = await claudeAgentChat(agent.id, message, systemPrompt, historyMessages);
      response = claudeResult.response;
      provider = `claude:${claudeResult.model}`;
    } else {
      const completion = await openai.chat.completions.create({
        model: "gpt-4o",
        messages,
        max_completion_tokens: 2048,
        temperature: 0.7,
      });
      response = completion.choices[0]?.message?.content || "I apologize, I'm unable to respond at the moment.";
    }
  } catch (aiError: unknown) {
    console.warn(`[doctor-consult] AI provider error, trying fallback:`, aiError);
    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      messages,
      max_completion_tokens: 2048,
      temperature: 0.7,
    });
    response = completion.choices[0]?.message?.content || "I apologize, I'm unable to respond at the moment.";
  }

  if (!response.includes("private domain") && !response.includes("practitioner's discretion")) {
    response = response + "\n\n---\n*" + PMA_CONSULT_DISCLAIMER + "*";
  }

  return { response, provider };
}

export function registerDoctorRoutes(app: Express): void {
  app.get("/api/doctor/patients", requireRole("admin", "doctor"), (_req: Request, res: Response) => {
    res.redirect(301, "/api/doctor/members");
  });

  app.get("/api/doctor/members/:id", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const member = await storage.getPatientRecord(req.params.id);
      if (!member) {
        return res.status(404).json({ success: false, error: "Member not found" });
      }
      const uploads = await storage.getPatientUploads(member.id);
      const protocols = await storage.getPatientProtocols(member.id);
      res.json({ success: true, member, uploads, protocols });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get("/api/doctor/patients/:id", requireRole("admin", "doctor"), (req: Request, res: Response) => {
    res.redirect(301, `/api/doctor/members/${req.params.id}`);
  });

  app.post("/api/doctor/members", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const isPrivileged = isPrivilegedUser(req);
      const userId = req.user?.id as string;
      const doctorId = req.body.doctorId || userId;
      const { name, email, phone, dateOfBirth, memberId, memberName, memberEmail, ...rest } = req.body;

      const safeName = memberName || name || "Unknown";
      const safeMemberId = memberId || safeName.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + Date.now().toString(36);

      let parsedDob: Date | null = null;
      if (dateOfBirth && dateOfBirth !== "") {
        const d = new Date(dateOfBirth);
        if (!isNaN(d.getTime())) {
          parsedDob = d;
        }
      }

      const member = await storage.createPatientRecord({
        ...rest,
        doctorId,
        memberId: safeMemberId,
        memberName: safeName,
        memberEmail: memberEmail || email || null,
        phone: phone || null,
        dateOfBirth: parsedDob,
      });
      res.json({ success: true, member });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/doctor/patients", requireRole("admin", "doctor"), (req: Request, res: Response) => {
    res.redirect(307, "/api/doctor/members");
  });

  app.put("/api/doctor/members/:id", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const updates = { ...req.body };

      if ("name" in updates) {
        updates.memberName = updates.name;
        delete updates.name;
      }
      if ("email" in updates) {
        updates.memberEmail = updates.email;
        delete updates.email;
      }
      if ("dateOfBirth" in updates) {
        if (updates.dateOfBirth && updates.dateOfBirth !== "") {
          const d = new Date(updates.dateOfBirth);
          updates.dateOfBirth = !isNaN(d.getTime()) ? d : null;
        } else {
          updates.dateOfBirth = null;
        }
      }
      if ("lastVisitAt" in updates && typeof updates.lastVisitAt === "string") {
        const d = new Date(updates.lastVisitAt);
        updates.lastVisitAt = !isNaN(d.getTime()) ? d : null;
      }
      if ("nextAppointmentAt" in updates && typeof updates.nextAppointmentAt === "string") {
        const d = new Date(updates.nextAppointmentAt);
        updates.nextAppointmentAt = !isNaN(d.getTime()) ? d : null;
      }
      const member = await storage.updatePatientRecord(req.params.id, updates);
      res.json({ success: true, member });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.put("/api/doctor/patients/:id", requireRole("admin", "doctor"), (req: Request, res: Response) => {
    res.redirect(307, `/api/doctor/members/${req.params.id}`);
  });

  app.get("/api/doctor/members/:memberId/uploads", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const uploads = await storage.getPatientUploads(req.params.memberId);
      res.json({ success: true, uploads });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/doctor/members/:memberId/uploads", requireRole("admin", "trustee", "doctor"), xrayUpload.single("file"), async (req: Request, res: Response) => {
    try {
      const doctorId = req.user?.id as string;
      const memberId = req.params.memberId;

      // Multipart path: a file is attached. Persist it to Drive, then record it.
      if (req.file) {
        const allowedMimeTypes = [
          'application/pdf',
          'image/jpeg', 'image/png', 'image/gif', 'image/webp',
        ];
        if (!allowedMimeTypes.includes(req.file.mimetype)) {
          return res.status(400).json({ success: false, error: "Invalid file type. Allowed: PDF, JPEG, PNG, GIF, WebP." });
        }
        if (req.file.size > 50 * 1024 * 1024) {
          return res.status(400).json({ success: false, error: "File too large. Maximum size is 50MB." });
        }

        const recordType = (req.body.recordType as string) || "other";
        const driveResult = await uploadBloodAnalysisFile(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype,
          memberId,
          recordType,
        );
        if (!driveResult.success || !driveResult.fileId) {
          return res.status(500).json({ success: false, error: "File could not be saved to Google Drive. Please try again." });
        }

        const upload = await storage.createPatientUpload({
          patientRecordId: memberId,
          uploadedBy: doctorId,
          uploadedByRole: "doctor",
          recordType: recordType as any,
          fileName: req.file.originalname,
          fileUrl: driveResult.webViewLink || null,
          driveFileId: driveResult.fileId,
          mimeType: req.file.mimetype,
          fileSize: req.file.size,
          description: req.body.description || null,
          notes: req.body.notes || null,
        });
        return res.json({ success: true, upload });
      }

      // JSON path (legacy): caller provides an already-hosted fileUrl.
      const upload = await storage.createPatientUpload({
        ...req.body,
        patientRecordId: memberId,
        uploadedBy: doctorId,
        uploadedByRole: "doctor"
      });
      res.json({ success: true, upload });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/doctor/patients/:patientId/uploads", requireRole("admin", "doctor"), (req: Request, res: Response) => {
    res.redirect(307, `/api/doctor/members/${req.params.patientId}/uploads`);
  });

  app.get("/api/doctor/protocols", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const isPrivileged = isPrivilegedUser(req);
      const protocols = isPrivileged
        ? await storage.getAllDoctorProtocols()
        : await storage.getDoctorProtocols(req.user?.id as string);
      res.json({ success: true, protocols });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/doctor/members/:memberId/protocols", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const doctorId = req.user?.id as string;
      const protocol = await storage.createPatientProtocol({
        ...req.body,
        patientRecordId: req.params.memberId,
        doctorId
      });
      if (protocol && protocol.id) {
        triggerAsyncIngest("generated_protocols", String(protocol.id));
      }
      res.json({ success: true, protocol });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/doctor/patients/:patientId/protocols", requireRole("admin", "doctor"), (req: Request, res: Response) => {
    res.redirect(307, `/api/doctor/members/${req.params.patientId}/protocols`);
  });

  app.put("/api/doctor/protocols/:id", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const protocol = await storage.updatePatientProtocol(req.params.id, req.body);
      if (protocol && protocol.id) {
        triggerAsyncIngest("generated_protocols", String(protocol.id));
      }
      res.json({ success: true, protocol });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get("/api/doctor/conversations", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const isPrivileged = isPrivilegedUser(req);
      const conversationList = isPrivileged
        ? await storage.getAllConversations()
        : await storage.getConversations(req.user?.id as string);
      res.json({ success: true, conversations: conversationList });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get("/api/doctor/conversations/:id/messages", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      const isPrivileged = isPrivilegedUser(req);
      const conversation = await storage.getConversation(req.params.id);
      if (!conversation || (!isPrivileged && !conversation.participantIds.includes(userId))) {
        return res.status(403).json({ success: false, error: "Not a participant in this conversation" });
      }
      const messages = await storage.getMessages(req.params.id);
      res.json({ success: true, messages });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/doctor/conversations", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      const { participantIds } = req.body;
      if (!participantIds || !Array.isArray(participantIds) || !participantIds.includes(userId)) {
        return res.status(403).json({ success: false, error: "You must be a participant in the conversation" });
      }
      const isPrivileged = isPrivilegedUser(req);
      if (!isPrivileged) {
        const otherParticipants = participantIds.filter((id: string) => id !== userId);
        for (const pId of otherParticipants) {
          const authorized = await isDoctorsMember(userId, pId);
          if (!authorized) {
            return res.status(403).json({ success: false, error: "One or more participants are not your enrolled members" });
          }
        }
      }
      const conversation = await storage.createConversation(req.body);
      res.json({ success: true, conversation });
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ success: false, error: errMsg });
    }
  });

  app.post("/api/doctor/messages", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      const isPrivileged = isPrivilegedUser(req);
      const { recipientId, conversationId } = req.body;
      if (recipientId && !isPrivileged) {
        const authorized = await isDoctorsMember(userId, recipientId);
        if (!authorized) {
          return res.status(403).json({ success: false, error: "Recipient is not your enrolled member" });
        }
      }
      if (conversationId) {
        const conversation = await storage.getConversation(conversationId);
        if (!conversation || (!isPrivileged && !conversation.participantIds.includes(userId))) {
          return res.status(403).json({ success: false, error: "Not a participant in this conversation" });
        }
        if (recipientId && !conversation.participantIds.includes(recipientId)) {
          return res.status(403).json({ success: false, error: "Recipient is not a participant in this conversation" });
        }
      }
      const message = await storage.createMessage({ ...req.body, senderId: userId, senderRole: "doctor" });
      res.json({ success: true, message });
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ success: false, error: errMsg });
    }
  });

  app.put("/api/doctor/messages/:id/read", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      const existingMessages = await db.select().from(doctorPatientMessages).where(eq(doctorPatientMessages.id, req.params.id));
      if (existingMessages.length === 0) {
        return res.status(404).json({ success: false, error: "Message not found" });
      }
      if (existingMessages[0].recipientId !== userId) {
        return res.status(403).json({ success: false, error: "Only the recipient can mark a message as read" });
      }
      const message = await storage.markMessageRead(req.params.id);
      res.json({ success: true, message });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get("/api/doctor/messages/:patientId", requireRole("admin", "trustee", "doctor"), (req: Request, res: Response) => {
    res.redirect(301, `/api/doctor/member-messages/${req.params.patientId}`);
  });

  app.get("/api/doctor/member-messages/:memberId", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const doctorId = req.user?.id as string;
      const patientId = req.params.memberId;
      const isPrivileged = isPrivilegedUser(req);
      if (!isPrivileged) {
        const authorized = await isDoctorsMember(doctorId, patientId);
        if (!authorized) {
          return res.status(403).json({ success: false, error: "This member is not enrolled under your practice" });
        }
      }
      const messages = await storage.getMessagesBetween(doctorId, patientId);
      res.json(messages);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/doctor/messages/:patientId", requireRole("admin", "trustee", "doctor"), (req: Request, res: Response) => {
    res.redirect(307, `/api/doctor/member-messages/${req.params.patientId}`);
  });

  app.post("/api/doctor/member-messages/:memberId", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const doctorId = req.user?.id as string;
      const patientId = req.params.memberId;
      const isPrivileged = isPrivilegedUser(req);
      if (!isPrivileged) {
        const authorized = await isDoctorsMember(doctorId, patientId);
        if (!authorized) {
          return res.status(403).json({ success: false, error: "This member is not enrolled under your practice" });
        }
      }
      const { messageText } = req.body;
      const doctorUser = await storage.getUser(doctorId);
      const patientUser = await storage.getUser(patientId);
      const doctorName = doctorUser?.firstName && doctorUser?.lastName
        ? `${doctorUser.firstName} ${doctorUser.lastName}`
        : doctorUser?.email || "Doctor";
      const patientName = patientUser?.firstName && patientUser?.lastName
        ? `${patientUser.firstName} ${patientUser.lastName}`
        : patientUser?.email || "Member";
      const conversation = await storage.getOrCreateConversation(doctorId, doctorName, patientId, patientName);
      const message = await storage.createMessage({
        conversationId: conversation.id,
        senderId: doctorId,
        senderRole: "doctor",
        senderName: doctorName,
        recipientId: patientId,
        recipientRole: "member",
        recipientName: patientName,
        content: messageText,
      });
      res.json({ success: true, message });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get("/api/member/messages", requireRole("admin", "trustee", "member"), async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      const unreadMessages = await storage.getUnreadMessagesForUser(userId);
      const allConversations = await storage.getConversations(userId);
      const allMessages: any[] = [];
      for (const convo of allConversations) {
        const msgs = await storage.getMessages(convo.id);
        allMessages.push(...msgs);
      }
      allMessages.sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
      res.json({ messages: allMessages, unreadCount: unreadMessages.length });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/member/messages/:doctorId", requireRole("admin", "trustee", "member"), async (req: Request, res: Response) => {
    try {
      const memberId = req.user?.id as string;
      const doctorId = req.params.doctorId;
      const { messageText } = req.body;
      const existingConversations = await storage.getConversations(memberId);
      const hasExistingConvo = existingConversations.some(c => c.participantIds.includes(doctorId));
      if (!hasExistingConvo) {
        const priorMessages = await storage.getMessagesBetween(memberId, doctorId);
        if (priorMessages.length === 0) {
          return res.status(403).json({ success: false, error: "You can only reply to doctors who have messaged you first" });
        }
      }
      const memberUser = await storage.getUser(memberId);
      const doctorUser = await storage.getUser(doctorId);
      const memberName = memberUser?.firstName && memberUser?.lastName
        ? `${memberUser.firstName} ${memberUser.lastName}`
        : memberUser?.email || "Member";
      const doctorName = doctorUser?.firstName && doctorUser?.lastName
        ? `${doctorUser.firstName} ${doctorUser.lastName}`
        : doctorUser?.email || "Doctor";
      const conversation = await storage.getOrCreateConversation(doctorId, doctorName, memberId, memberName);
      const message = await storage.createMessage({
        conversationId: conversation.id,
        senderId: memberId,
        senderRole: "member",
        senderName: memberName,
        recipientId: doctorId,
        recipientRole: "doctor",
        recipientName: doctorName,
        content: messageText,
      });
      res.json({ success: true, message });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.put("/api/member/messages/:id/read", requireRole("admin", "trustee", "member"), async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      const existingMessages = await db.select().from(doctorPatientMessages).where(eq(doctorPatientMessages.id, req.params.id));
      if (existingMessages.length === 0) {
        return res.status(404).json({ success: false, error: "Message not found" });
      }
      if (existingMessages[0].recipientId !== userId) {
        return res.status(403).json({ success: false, error: "Only the recipient can mark a message as read" });
      }
      const message = await storage.markMessageRead(req.params.id);
      res.json({ success: true, message });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/ai/analyze-image", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const { patientUploadId, analysisType, imageData } = req.body;
      const requestedBy = req.user?.id as string;

      const startTime = Date.now();
      let analysisResult: any;
      let findings: Array<{ area: string; description: string; confidence: number }> = [];
      let inferenceSucceeded = false;

      if (analysisType === "skin" && imageData) {
        const SKIN_MODEL = "VRJBro/skin-cancer-detection";
        const base64Data = imageData.includes(",") ? imageData.split(",")[1] : imageData;
        const imageBuffer = Buffer.from(base64Data, "base64");

        let classification: Array<{ label: string; score: number }> = [];
        try {
          const hf = new HfInference(process.env.HUGGINGFACE_API_KEY);
          classification = await hf.imageClassification({
            model: SKIN_MODEL,
            data: new Blob([imageBuffer]),
          }) as Array<{ label: string; score: number }>;
        } catch (hfError: any) {
          console.error("[Skin Analysis] HuggingFace model error:", hfError.message);
          classification = [{ label: "Unable to classify - model unavailable", score: 0 }];
        }

        const topResult = classification[0] || { label: "unknown", score: 0 };
        const confidence = topResult.score;
        // Widened suspicious-token vocabulary: covers melanoma, basal/squamous
        // cell carcinoma, actinic keratosis, dysplastic/atypical nevi, and the
        // common HuggingFace label formats (e.g. "mel", "bcc", "scc", "akiec").
        const labelLower = topResult.label.toLowerCase();
        const SUSPICIOUS_TOKENS = [
          "malignant", "melanoma", "cancer", "carcinoma",
          "basal cell", "bcc", "squamous", "scc",
          "actinic", "keratosis", "akiec",
          "dysplastic", "atypical", "suspicious",
          "mel ", "mel_", " mel"
        ];
        const isSuspicious = SUSPICIOUS_TOKENS.some(tok => labelLower.includes(tok));
        // Confidence-aware risk wording. Below 0.50 we say "indeterminate"
        // rather than asserting either way, which previously gave doctors a
        // false sense of certainty on noisy low-confidence outputs.
        const inferenceReady = classification.length > 0
          && classification[0].label !== "Unable to classify - model unavailable";
        // 2026 dermatology-imaging upgrade pass: introduced a `borderline`
        // tier between 0.50 and 0.75 for suspicious labels. Current literature
        // on dermoscopic CNN classifiers (Esteva 2017, Tschandl ISIC 2020, and
        // 2024–2026 follow-ups) shows that single-image confidence in the
        // 0.5–0.75 band carries roughly 50–70% PPV for melanoma — high enough
        // to warrant dermoscopy referral, too low to assert "suspicious"
        // without qualification. Above 0.75 the model is well-calibrated
        // enough to surface as `elevated`. Below 0.50 stays `indeterminate`.
        const SKIN_INDETERMINATE_BELOW = 0.5;
        const SKIN_BORDERLINE_BELOW = 0.75;
        const tier = !inferenceReady ? "indeterminate"
          : confidence < SKIN_INDETERMINATE_BELOW ? "indeterminate"
          : isSuspicious && confidence < SKIN_BORDERLINE_BELOW ? "borderline"
          : isSuspicious ? "elevated"
          : "low";
        const riskCopy = (suspiciousText: string, benignText: string, indetText: string) =>
          tier === "elevated" || tier === "borderline" ? suspiciousText
          : tier === "low" ? benignText
          : indetText;

        const abcdeCriteria = {
          asymmetry: {
            assessed: true,
            description: riskCopy(
              "Lesion shape may show asymmetry — verify on physical exam.",
              "Lesion appears relatively symmetrical on this image.",
              "Image-based asymmetry unclear at current confidence; clinical exam needed."
            ),
            risk: tier
          },
          border: {
            assessed: true,
            description: riskCopy(
              "Border irregularity may be present — examine for notching or scalloping.",
              "Borders appear well-defined on this image.",
              "Border assessment indeterminate from image alone."
            ),
            risk: tier
          },
          color: {
            assessed: true,
            description: riskCopy(
              "Color variation may be present — note any blue-grey, black, or red zones.",
              "Coloration appears relatively uniform on this image.",
              "Color uniformity indeterminate; consider dermoscopy."
            ),
            risk: tier
          },
          diameter: {
            assessed: true,
            description: "Diameter assessment requires physical measurement; lesions >6 mm warrant closer evaluation.",
            risk: "requires_measurement"
          },
          evolution: {
            assessed: false,
            description: "Single-image analysis — change-over-time tracking requires longitudinal photos.",
            risk: "insufficient_data"
          }
        };

        const processingTimeMs = Date.now() - startTime;
        const findingsAssessmentByTier = {
          elevated: "Lesion shows characteristics that may warrant further evaluation",
          borderline: "Lesion shows possibly-suspicious features at moderate confidence — dermoscopy referral recommended for confirmation",
          low: "Lesion does not show high-risk characteristics at current confidence",
          indeterminate: "Confidence below threshold — repeat with a higher-quality dermoscopic image before drawing conclusions",
        } as const;
        findings = [
          { area: "Classification", description: `Primary classification: ${topResult.label}`, confidence },
          { area: "Assessment", description: findingsAssessmentByTier[tier], confidence },
          ...classification.slice(1, 4).map(c => ({ area: "Differential", description: `${c.label} (${(c.score * 100).toFixed(1)}%)`, confidence: c.score }))
        ];
        inferenceSucceeded = classification.length > 0 && classification[0].label !== "Unable to classify - model unavailable";

        // Top-level assessment now follows the same tier the ABCDE copy
        // uses, so a low-confidence benign label no longer falsely reports
        // "Appears benign" — instead it surfaces as "Indeterminate".
        const assessmentByTier = {
          elevated: "Suspicious — further dermatological evaluation recommended",
          borderline: "Possibly suspicious at moderate confidence — recommend dermoscopy referral; do not rely on single-image AI verdict",
          low: "Appears benign at current confidence — routine monitoring advised",
          indeterminate: "Indeterminate — confidence below threshold or model output unclear; repeat with a higher-quality dermoscopic image and confirm clinically",
        } as const;

        analysisResult = {
          success: inferenceSucceeded,
          analysisType: "skin",
          model: SKIN_MODEL,
          result: {
            classification: topResult.label,
            allClassifications: classification.slice(0, 5),
            assessment: assessmentByTier[tier],
            isSuspicious,
            tier,
            confidence,
            abcdeCriteria,
            findings,
            disclaimer: "This AI analysis is for educational and research purposes only within the PMA. It does not constitute wellness guidance or clinical assessment. Skin lesion assessment should always be performed by a qualified practitioner. The ABCDE criteria annotations are AI-estimated and must be confirmed through clinical examination."
          },
          processingTimeMs
        };
      } else {
        const modelId = analysisType === "xray" ? "jiviai/Jivi-RadX-v1" : "VRJBro/skin-cancer-detection";

        try {
          const hf = new HfInference(process.env.HUGGINGFACE_API_KEY);
          const imageBuffer = Buffer.from(imageData.replace(/^data:image\/\w+;base64,/, ''), 'base64');
          const classifications = await hf.imageClassification({
            model: modelId,
            data: new Blob([imageBuffer]),
          });

          findings = classifications.map((c: any) => ({
            area: c.label || "Classification",
            description: `Pattern detected: ${c.label}`,
            confidence: c.score || 0,
          }));
        } catch (hfError: any) {
          console.error("[AI Analyze] HuggingFace API error:", hfError.message);
          findings = [
            { area: "Analysis Failed", description: `Model inference error: ${hfError.message}. Please try again later.`, confidence: 0 }
          ];
        }

        const processingTimeMs = Date.now() - startTime;
        inferenceSucceeded = findings.length > 0 && findings[0].area !== "Analysis Failed";

        analysisResult = {
          success: inferenceSucceeded,
          analysisType,
          model: modelId,
          result: {
            findings,
            disclaimer: "This AI analysis is for educational and research purposes only within the PMA. It does not constitute wellness guidance. All findings should be reviewed by a qualified practitioner."
          },
          processingTimeMs
        };
      }

      const { aiAnalysisRequests } = await import("@shared/schema");
      const avgConfidence = findings.length > 0
        ? (findings.reduce((sum, f) => sum + f.confidence, 0) / findings.length).toFixed(4)
        : "0";

      await db.insert(aiAnalysisRequests).values({
        patientUploadId: patientUploadId || "demo",
        requestedBy,
        analysisType,
        model: analysisResult.model,
        status: inferenceSucceeded ? "completed" : "failed",
        result: analysisResult.result,
        confidence: avgConfidence,
        processingTimeMs: analysisResult.processingTimeMs,
        errorMessage: inferenceSucceeded ? undefined : findings[0]?.description,
        completedAt: new Date()
      });

      res.json(analysisResult);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/xray/upload-analyze", requireRole("admin", "trustee", "doctor"), xrayUpload.single("file"), async (req: Request, res: Response) => {
    try {
      if (!req.file) return res.status(400).json({ success: false, error: "No file uploaded" });

      const { patientId } = req.body;
      const requestedBy = req.user?.id as string;
      const startTime = Date.now();

      const allowedMimeTypes = ['image/jpeg', 'image/png', 'application/dicom', 'application/octet-stream'];
      if (!allowedMimeTypes.includes(req.file.mimetype)) {
        return res.status(400).json({ success: false, error: "Invalid file type. Please upload JPEG, PNG, or DICOM." });
      }

      if (patientId && patientId !== "unassigned") {
        const patient = await storage.getPatientRecord(patientId);
        if (!patient) {
          return res.status(404).json({ success: false, error: "Member record not found." });
        }
        if (patient.doctorId !== requestedBy) {
          const isPrivileged = isPrivilegedUser(req);
          if (!isPrivileged) {
            return res.status(403).json({ success: false, error: "You do not have access to this member." });
          }
        }
      }

      let driveLink: string | undefined;
      let driveFileId: string | undefined;
      try {
        const driveResult = await uploadXrayFile(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype,
          patientId
        );
        if (driveResult.success) {
          driveLink = driveResult.webViewLink;
          driveFileId = driveResult.fileId;
        }
      } catch (driveError: any) {
        console.error("[X-Ray Upload] Drive upload failed (continuing with analysis):", driveError.message);
      }

      const { patientUploads, aiAnalysisRequests } = await import("@shared/schema");
      const patientRecordId = patientId || "unassigned";
      const [uploadRecord] = await db.insert(patientUploads).values({
        patientRecordId,
        uploadedBy: requestedBy,
        uploadedByRole: "doctor",
        recordType: "x_ray",
        fileName: req.file.originalname,
        fileUrl: driveLink || null,
        driveFileId: driveFileId || null,
        mimeType: req.file.mimetype,
        fileSize: req.file.size,
        description: `X-ray upload for member ${patientRecordId}`,
      }).returning();

      let findings: Array<{ area: string; description: string; confidence: number; annotation?: { region: string; severity: string } }> = [];
      const modelId = "jiviai/Jivi-RadX-v1";
      let inferenceSucceeded = true;

      try {
        const hf = new HfInference(process.env.HUGGINGFACE_API_KEY);
        const classifications = await hf.imageClassification({
          model: modelId,
          data: new Blob([new Uint8Array(req.file.buffer)]),
        });

        findings = classifications.map((c: any, idx: number) => ({
          area: c.label || "Classification",
          description: `Pattern detected: ${c.label}`,
          confidence: c.score || 0,
          annotation: {
            region: c.label || `region-${idx}`,
            severity: (c.score || 0) >= 0.8 ? "high" : (c.score || 0) >= 0.5 ? "moderate" : "low",
          }
        }));
      } catch (hfError: any) {
        console.error("[X-Ray Upload] HuggingFace inference error:", hfError.message);
        inferenceSucceeded = false;
        findings = [
          { area: "Analysis Unavailable", description: `Model inference failed: ${hfError.message}. Please try again later.`, confidence: 0 }
        ];
      }

      if (findings.length === 0) {
        findings = [{ area: "No Findings", description: "The model did not return any classifications for this image.", confidence: 0 }];
      }

      const processingTimeMs = Date.now() - startTime;
      const avgConfidence = findings.reduce((sum, f) => sum + f.confidence, 0) / findings.length;

      const analysisResult = {
        success: inferenceSucceeded,
        analysisType: "xray",
        model: modelId,
        result: {
          findings,
          disclaimer: "This AI analysis is for educational and research purposes only within the PMA. It does not constitute wellness guidance. All findings should be reviewed by a qualified practitioner."
        },
        processingTimeMs,
        driveLink,
        driveFileId
      };

      await db.insert(aiAnalysisRequests).values({
        patientUploadId: uploadRecord.id,
        requestedBy,
        analysisType: "xray",
        model: modelId,
        status: inferenceSucceeded ? "completed" : "failed",
        result: analysisResult.result,
        confidence: avgConfidence.toFixed(4),
        processingTimeMs,
        errorMessage: inferenceSucceeded ? undefined : findings[0]?.description,
        completedAt: new Date()
      });

      await db.update(patientUploads).set({
        aiAnalyzed: true,
        aiAnalysisResult: analysisResult.result,
        aiAnalyzedAt: new Date(),
        aiModel: modelId,
      }).where(eq(patientUploads.id, uploadRecord.id));

      res.json(analysisResult);
    } catch (error: any) {
      console.error("[X-Ray Upload] Error:", error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get("/api/xray/history", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const requestedBy = req.user?.id as string;
      const { aiAnalysisRequests } = await import("@shared/schema");
      const analyses = await db.select()
        .from(aiAnalysisRequests)
        .where(and(
          eq(aiAnalysisRequests.analysisType, "xray"),
          eq(aiAnalysisRequests.requestedBy, requestedBy)
        ))
        .orderBy(desc(aiAnalysisRequests.createdAt))
        .limit(20);

      res.json({ success: true, analyses });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message, analyses: [] });
    }
  });

  app.get("/api/xray/history/:patientId", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const requestedBy = req.user?.id as string;
      const { patientId } = req.params;

      const patient = await storage.getPatientRecord(patientId);
      if (!patient) {
        return res.status(404).json({ success: false, error: "Member not found", analyses: [] });
      }
      if (patient.doctorId !== requestedBy) {
        const isPrivileged = isPrivilegedUser(req);
        if (!isPrivileged) {
          return res.status(403).json({ success: false, error: "Access denied", analyses: [] });
        }
      }

      const { patientUploads } = await import("@shared/schema");
      const uploads = await db.select()
        .from(patientUploads)
        .where(and(
          eq(patientUploads.patientRecordId, patientId),
          eq(patientUploads.recordType, "x_ray")
        ))
        .orderBy(desc(patientUploads.createdAt));

      res.json({ success: true, analyses: uploads });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message, analyses: [] });
    }
  });

  app.get("/api/doctor/analytics", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const isPrivileged = isPrivilegedUser(req);
      const patients = isPrivileged
        ? await storage.getAllPatientRecords()
        : await storage.getPatientRecords(req.user?.id as string);
      const protocols = isPrivileged
        ? await storage.getAllDoctorProtocols()
        : await storage.getDoctorProtocols(req.user?.id as string);

      const analytics = {
        totalMembers: patients.length,
        activeMembers: patients.filter(p => p.status === "active").length,
        totalProtocols: protocols.length,
        activeProtocols: protocols.filter(p => p.status === "active").length,
        completedProtocols: protocols.filter(p => p.status === "completed").length,
        averageComplianceScore: protocols.filter(p => p.complianceScore).reduce((sum, p) => sum + (p.complianceScore || 0), 0) / Math.max(protocols.filter(p => p.complianceScore).length, 1)
      };

      res.json({ success: true, analytics });
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ success: false, error: errMsg });
    }
  });

  const scienceAgentIds = new Set(getAgentsByDivision("science").map(a => a.id.toLowerCase()));

  app.get("/api/doctor/consult/agents", requireRole("admin", "trustee", "doctor"), async (_req: Request, res: Response) => {
    const scienceAgents = getAgentsByDivision("science").map(a => ({
      id: a.id,
      name: a.name,
      title: a.title,
      specialty: a.specialty,
      catchphrase: a.catchphrase,
      portrait: a.portrait,
    }));
    res.json({ success: true, agents: scienceAgents });
  });

  async function resolveDoctorName(userId: string | undefined): Promise<string> {
    if (!userId) return "Doctor";
    const doctorUser = await storage.getUser(userId);
    return (doctorUser as Record<string, unknown>)?.name as string || doctorUser?.email || "Doctor";
  }

  // List all of the current user's saved consult conversations (newest first).
  // Filtered by agent client-side; returns every conversation the user owns.
  app.get("/api/doctor/consult/conversations", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      const rows = await db
        .select()
        .from(consultConversations)
        .where(eq(consultConversations.userId, userId))
        .orderBy(desc(consultConversations.updatedAt));
      res.json({ success: true, conversations: rows });
    } catch (error: unknown) {
      console.error("List consult conversations error:", error);
      res.status(500).json({ error: error instanceof Error ? error.message : "Unknown error" });
    }
  });

  // Create a new (empty) consult conversation for an agent.
  app.post("/api/doctor/consult/conversations", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const { agentId, title } = req.body as { agentId?: string; title?: string };
      if (!agentId) return res.status(400).json({ error: "agentId is required" });
      if (!scienceAgentIds.has(agentId.toLowerCase())) {
        return res.status(403).json({ error: "Only Science Division agents are available for doctor consultation" });
      }
      const agent = agents.find(a => a.id.toLowerCase() === agentId.toLowerCase());
      if (!agent) return res.status(404).json({ error: "Agent not found" });

      const userId = req.user?.id as string;
      const userName = await resolveDoctorName(userId);
      const [conversation] = await db
        .insert(consultConversations)
        .values({
          userId,
          userName,
          agentId: agent.id,
          agentName: agent.name,
          title: title?.trim() || "New Consultation",
        })
        .returning();
      res.status(201).json({ success: true, conversation });
    } catch (error: unknown) {
      console.error("Create consult conversation error:", error);
      res.status(500).json({ error: error instanceof Error ? error.message : "Unknown error" });
    }
  });

  // Fetch a single conversation with its full transcript (ownership enforced).
  app.get("/api/doctor/consult/conversations/:id", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) return res.status(400).json({ error: "Invalid conversation id" });
      const [conversation] = await db.select().from(consultConversations).where(eq(consultConversations.id, id));
      if (!conversation || conversation.userId !== (req.user?.id as string)) {
        return res.status(404).json({ error: "Conversation not found" });
      }
      const messages = await db
        .select()
        .from(consultMessages)
        .where(eq(consultMessages.conversationId, id))
        .orderBy(consultMessages.createdAt);
      res.json({ success: true, conversation, messages });
    } catch (error: unknown) {
      console.error("Get consult conversation error:", error);
      res.status(500).json({ error: error instanceof Error ? error.message : "Unknown error" });
    }
  });

  // Delete a conversation and its messages (ownership enforced).
  app.delete("/api/doctor/consult/conversations/:id", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) return res.status(400).json({ error: "Invalid conversation id" });
      const [conversation] = await db.select().from(consultConversations).where(eq(consultConversations.id, id));
      if (!conversation || conversation.userId !== (req.user?.id as string)) {
        return res.status(404).json({ error: "Conversation not found" });
      }
      await db.delete(consultMessages).where(eq(consultMessages.conversationId, id));
      await db.delete(consultConversations).where(eq(consultConversations.id, id));
      res.status(204).end();
    } catch (error: unknown) {
      console.error("Delete consult conversation error:", error);
      res.status(500).json({ error: error instanceof Error ? error.message : "Unknown error" });
    }
  });

  // Send a message in a saved conversation: persists the user message, generates
  // the agent reply from the stored transcript, persists it, and returns it.
  app.post("/api/doctor/consult/conversations/:id/messages", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) return res.status(400).json({ error: "Invalid conversation id" });
      const { message, patientContext } = req.body as { message?: string; patientContext?: ConsultPatientContext };
      if (!message) return res.status(400).json({ error: "message is required" });

      const [conversation] = await db.select().from(consultConversations).where(eq(consultConversations.id, id));
      if (!conversation || conversation.userId !== (req.user?.id as string)) {
        return res.status(404).json({ error: "Conversation not found" });
      }

      const agent = agents.find(a => a.id.toLowerCase() === conversation.agentId.toLowerCase());
      if (!agent) return res.status(404).json({ error: "Agent not found" });

      const priorMessages = await db
        .select()
        .from(consultMessages)
        .where(eq(consultMessages.conversationId, id))
        .orderBy(consultMessages.createdAt);
      const history = priorMessages.map(m => ({ role: m.role, content: m.content }));

      // Generate the reply BEFORE writing anything so a provider failure never
      // leaves a dangling user message with no answer in the transcript.
      const doctorName = await resolveDoctorName(req.user?.id as string);
      const { response, provider } = await generateConsultReply(agent, doctorName, message, history, patientContext);

      const updates: { updatedAt: Date; title?: string } = { updatedAt: new Date() };
      if (conversation.title === "New Consultation" && priorMessages.length === 0) {
        updates.title = message.length > 60 ? message.slice(0, 60).trim() + "…" : message.trim();
      }

      // Persist the user message, assistant reply, and conversation bump atomically.
      await db.transaction(async (tx) => {
        await tx.insert(consultMessages).values({ conversationId: id, role: "user", content: message });
        await tx.insert(consultMessages).values({ conversationId: id, role: "assistant", content: response });
        await tx.update(consultConversations).set(updates).where(eq(consultConversations.id, id));
      });

      res.json({
        success: true,
        response,
        provider,
        agent: { id: agent.id, name: agent.name, title: agent.title, specialty: agent.specialty },
      });
    } catch (error: unknown) {
      console.error("Consult conversation message error:", error);
      res.status(500).json({ error: error instanceof Error ? error.message : "Unknown error" });
    }
  });

  app.post("/api/doctor/consult/:agentId", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const { agentId } = req.params;
      const { message, history = [], patientContext } = req.body;
      if (!message) return res.status(400).json({ error: "message is required" });

      if (!scienceAgentIds.has(agentId.toLowerCase())) {
        return res.status(403).json({ error: "Only Science Division agents are available for doctor consultation" });
      }

      const agent = agents.find(a => a.id.toLowerCase() === agentId.toLowerCase());
      if (!agent) return res.status(404).json({ error: "Agent not found" });

      const doctorName = await resolveDoctorName(req.user?.id as string);
      const { response, provider } = await generateConsultReply(
        agent,
        doctorName,
        message,
        history as Array<{ role: string; content: string }>,
        patientContext,
      );

      res.json({
        success: true,
        response,
        provider,
        agent: { id: agent.id, name: agent.name, title: agent.title, specialty: agent.specialty },
      });
    } catch (error: unknown) {
      console.error("Doctor consult chat error:", error);
      const errMsg = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ error: errMsg });
    }
  });
}
