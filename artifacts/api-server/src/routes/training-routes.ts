import type { Express, Request, Response } from "express";
import { requireAuth, requireRole, getUserId } from "../working-auth";
import { storage } from "../storage";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { trainingModuleSections, trainingModuleKeyPoints, trainingCertifications, quizAttempts, quizzes, trackModules, moduleQuizzes, trainingModules, trainingTracks, achievements, dianeKnowledge } from "@shared/schema";
import { insertUserProgressSchema } from "@shared/schema";
import { and, inArray } from "drizzle-orm";
import { notificationService } from "../services/notification-service";
import { triggerAsyncIngest } from "../services/rag-ingestion";
import OpenAI from "openai";
import { createOpenAIClient } from "../utils/openai-key";
import { cacheMiddleware, CACHE_TTL } from "../lib/cache";

export function registerTrainingRoutes(app: Express): void {
  app.get("/api/training/modules", cacheMiddleware(CACHE_TTL.MEDIUM, "training"), async (req: Request, res: Response) => {
    try {
      const modules = await storage.getTrainingModules();
      res.json(modules);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/training/modules/:slug", async (req: Request, res: Response) => {
    try {
      const module = await storage.getTrainingModuleBySlug(req.params.slug);
      if (!module) {
        return res.status(404).json({ error: "Module not found" });
      }
      res.json(module);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/training/modules/:moduleId/content", requireAuth, async (req: Request, res: Response) => {
    try {
      const { moduleId } = req.params;

      const sections = await db.select()
        .from(trainingModuleSections)
        .where(eq(trainingModuleSections.moduleId, moduleId))
        .orderBy(trainingModuleSections.sortOrder);

      const keyPoints = await db.select()
        .from(trainingModuleKeyPoints)
        .where(eq(trainingModuleKeyPoints.moduleId, moduleId))
        .orderBy(trainingModuleKeyPoints.sortOrder);

      res.json({
        sections: sections.map(s => ({ title: s.title, content: s.content, imageUrl: s.imageUrl })),
        keyPoints: keyPoints.map(k => k.point),
      });
    } catch (error: any) {
      console.error("[Training] Error fetching module content:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/training/tracks", cacheMiddleware(CACHE_TTL.MEDIUM, "training"), async (req: Request, res: Response) => {
    try {
      const tracks = await storage.getTrainingTracks();
      res.json(tracks);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/training/tracks/:slug", async (req: Request, res: Response) => {
    try {
      const track = await storage.getTrainingTrackBySlug(req.params.slug);
      if (!track) {
        return res.status(404).json({ error: "Track not found" });
      }
      res.json(track);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Returns a track plus its ordered modules, each annotated with its required
  // quiz id, so the catalog can render a track's curriculum and gate the
  // completion certificate. Accepts a track slug or id.
  app.get("/api/training/tracks/:slug/modules", async (req: Request, res: Response) => {
    try {
      let track = await storage.getTrainingTrackBySlug(req.params.slug);
      if (!track) {
        const [byId] = await db.select().from(trainingTracks).where(eq(trainingTracks.id, req.params.slug)).limit(1);
        track = byId;
      }
      if (!track) {
        return res.status(404).json({ error: "Track not found" });
      }

      const tms = await db.select().from(trackModules)
        .where(eq(trackModules.trackId, track.id))
        .orderBy(trackModules.sortOrder);
      const moduleIds = tms.map(t => t.moduleId);

      const mods = moduleIds.length
        ? await db.select().from(trainingModules).where(inArray(trainingModules.id, moduleIds))
        : [];
      const mqs = moduleIds.length
        ? await db.select().from(moduleQuizzes).where(inArray(moduleQuizzes.moduleId, moduleIds))
        : [];

      const modules = tms.map(tm => {
        const m = mods.find(x => x.id === tm.moduleId);
        const mq = mqs.find(q => q.moduleId === tm.moduleId);
        return m ? { ...m, sortOrder: tm.sortOrder, isRequired: tm.isRequired, quizId: mq?.quizId ?? null } : null;
      }).filter(Boolean);

      res.json({ success: true, track, modules });
    } catch (error: any) {
      console.error("[Training] Error fetching track modules:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Lightweight map of trackId -> [moduleId...] for the whole catalog, so the
  // UI can compute per-track progress without N requests. Data-derived.
  app.get("/api/training/track-modules-map", cacheMiddleware(CACHE_TTL.MEDIUM, "training"), async (_req: Request, res: Response) => {
    try {
      const rows = await db.select().from(trackModules).orderBy(trackModules.sortOrder);
      const map: Record<string, string[]> = {};
      for (const r of rows) {
        (map[r.trackId] ??= []).push(r.moduleId);
      }
      res.json({ success: true, map });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/my/certifications", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      const certs = await db.select()
        .from(trainingCertifications)
        .where(eq(trainingCertifications.userId, userId))
        .orderBy(trainingCertifications.createdAt);
      res.json({ success: true, certifications: certs });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get("/api/certifications/:userId", requireAuth, async (req: Request, res: Response) => {
    // requireAuth guarantees req.user is set; getUserId returns the canonical id.
    try {
      const { userId } = req.params;
      const requestingUserId = getUserId(req);
      const userRole = (req as any).user?.role;
      if (userId !== requestingUserId && userRole !== "admin" && userRole !== "trustee") {
        return res.status(403).json({ success: false, error: "Access denied" });
      }
      const certs = await db.select()
        .from(trainingCertifications)
        .where(eq(trainingCertifications.userId, userId))
        .orderBy(trainingCertifications.createdAt);
      res.json({ success: true, certifications: certs });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/certifications/issue", requireRole("admin", "trustee"), async (req: Request, res: Response) => {
    try {
      const { userId, certificationType, referenceId, referenceTitle, score, passingScore } = req.body;

      if (!userId || !certificationType || !referenceId || !referenceTitle) {
        return res.status(400).json({ success: false, error: "Missing required fields" });
      }

      const status = score >= (passingScore || 80) ? "passed" : "failed";
      const timestamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      const certNumber = `ALLIO-${certificationType.toUpperCase().slice(0, 3)}-${timestamp}`;
      const verificationCode = `V${Math.random().toString(36).substring(2, 10).toUpperCase()}`;

      const [certification] = await db.insert(trainingCertifications).values({
        userId,
        certificationType,
        referenceId,
        referenceTitle,
        status,
        score,
        passingScore: passingScore || 80,
        attemptsUsed: 1,
        certificateNumber: status === "passed" ? certNumber : null,
        verificationCode: status === "passed" ? verificationCode : null,
        issuedAt: status === "passed" ? new Date() : null,
      }).returning();

      res.json({
        success: true,
        certification,
        passed: status === "passed",
        message: status === "passed"
          ? `Congratulations! You've earned your ${referenceTitle} certification.`
          : `Score: ${score}%. Passing score is ${passingScore || 80}%. Please try again.`
      });
    } catch (error: any) {
      console.error("[Certification] Error issuing certification:", error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get("/api/certifications/verify/:code", async (req: Request, res: Response) => {
    try {
      const { code } = req.params;
      const [cert] = await db.select()
        .from(trainingCertifications)
        .where(eq(trainingCertifications.verificationCode, code))
        .limit(1);

      if (!cert) {
        return res.status(404).json({ success: false, error: "Certificate not found" });
      }

      res.json({
        success: true,
        valid: cert.status === "passed",
        certification: {
          certificateNumber: cert.certificateNumber,
          referenceTitle: cert.referenceTitle,
          issuedAt: cert.issuedAt,
          status: cert.status,
          score: cert.score
        }
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Generic track-completion certificate. Verifies that the member has passed
  // every required module quiz in the track, then idempotently issues a "track"
  // certificate and awards the track's achievement badges. Works for any track.
  app.post("/api/certifications/track/:trackId/complete", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const trackId = req.params.trackId;
      const PASSING_SCORE = 80;

      let [track] = await db.select().from(trainingTracks).where(eq(trainingTracks.id, trackId)).limit(1);
      if (!track) {
        const bySlug = await storage.getTrainingTrackBySlug(trackId);
        if (bySlug) track = bySlug as any;
      }
      if (!track) {
        return res.status(404).json({ success: false, error: "Track not found" });
      }

      const requiredModules = await db.select().from(trackModules)
        .where(and(eq(trackModules.trackId, track.id), eq(trackModules.isRequired, true)));

      if (requiredModules.length === 0) {
        return res.status(400).json({ success: false, error: "This track has no required modules configured." });
      }

      const incompleteModules: string[] = [];
      const passedScores: number[] = [];

      for (const tm of requiredModules) {
        const requiredQuizzes = await db.select().from(moduleQuizzes)
          .where(and(eq(moduleQuizzes.moduleId, tm.moduleId), eq(moduleQuizzes.isRequired, true)));

        if (requiredQuizzes.length === 0) continue;

        let moduleBest = 0;
        let modulePassed = true;
        for (const mq of requiredQuizzes) {
          const allAttempts = await db.select().from(quizAttempts)
            .where(and(eq(quizAttempts.userId, userId), eq(quizAttempts.quizId, mq.quizId)));
          const best = allAttempts
            .filter(a => a.completedAt)
            .reduce((mx, a) => Math.max(mx, a.percentage ?? 0), 0);
          moduleBest = Math.max(moduleBest, best);
          if (!allAttempts.some(a => a.completedAt && (a.percentage ?? 0) >= PASSING_SCORE)) {
            modulePassed = false;
          }
        }
        if (!modulePassed) {
          incompleteModules.push(tm.moduleId);
        } else {
          passedScores.push(moduleBest);
        }
      }

      if (incompleteModules.length > 0) {
        return res.status(400).json({
          success: false,
          error: `Complete all ${requiredModules.length} required modules with passing quiz scores (≥${PASSING_SCORE}%) before claiming this certificate.`,
          incompleteModules,
        });
      }

      // If this track has a final certification exam (convention: a quiz whose
      // slug is `${track.slug}-final-exam`, e.g. the NuLife tracks), a passing
      // attempt on it is required before the certificate is issued. Tracks
      // without such an exam are unaffected and behave exactly as before.
      const [finalExam] = await db.select().from(quizzes)
        .where(eq(quizzes.slug, `${track.slug}-final-exam`))
        .limit(1);

      if (finalExam) {
        const examPassingScore = finalExam.passingScore ?? PASSING_SCORE;
        const examAttempts = await db.select().from(quizAttempts)
          .where(and(eq(quizAttempts.userId, userId), eq(quizAttempts.quizId, finalExam.id)));
        const examPassed = examAttempts.some(
          a => a.completedAt && (a.percentage ?? 0) >= examPassingScore,
        );
        if (!examPassed) {
          return res.status(400).json({
            success: false,
            error: `Pass the final certification exam (≥${examPassingScore}%) before claiming this certificate.`,
            finalExamRequired: true,
            finalExamId: finalExam.id,
          });
        }
      }

      // Award the track's achievement badges (module + track + certification),
      // idempotently — awardAchievement no-ops if already earned.
      const allAchievements = await db.select().from(achievements);
      const trackAchievements = allAchievements.filter(
        (a: any) => a.criteria && (a.criteria as any).trackId === track!.id
      );
      const awardedAchievements: string[] = [];
      for (const a of trackAchievements) {
        try {
          await storage.awardAchievement(userId, a.id, { trackId: track!.id });
          awardedAchievements.push(a.name);
        } catch { /* already earned */ }
      }

      const avgScore = passedScores.length
        ? Math.round(passedScores.reduce((s, n) => s + n, 0) / passedScores.length)
        : PASSING_SCORE;

      const existingCerts = await db.select().from(trainingCertifications)
        .where(and(
          eq(trainingCertifications.userId, userId),
          eq(trainingCertifications.referenceId, track.id),
          eq(trainingCertifications.status, "passed"),
        ))
        .limit(1);

      if (existingCerts.length > 0) {
        return res.json({
          success: true,
          alreadyCertified: true,
          certification: existingCerts[0],
          awardedAchievements,
          message: `You are already certified for ${track.title}.`,
        });
      }

      const certNumber = `FFPMA-${String(track.id).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8)}-${String(Date.now()).slice(-6)}`;
      const verificationCode = `CERT${Math.random().toString(36).substring(2, 10).toUpperCase()}`;

      const [certification] = await db.insert(trainingCertifications).values({
        userId,
        certificationType: "track",
        referenceId: track.id,
        referenceTitle: track.title,
        status: "passed",
        score: avgScore,
        passingScore: PASSING_SCORE,
        attemptsUsed: 1,
        maxAttempts: 99,
        certificateNumber: certNumber,
        verificationCode,
        issuedAt: new Date(),
        expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        metadata: { trackId: track.id, department: track.department },
      }).returning();

      res.json({
        success: true,
        passed: true,
        certification,
        awardedAchievements,
        message: `Congratulations! You have earned your ${track.title} certificate. Certificate #${certNumber}`,
      });
    } catch (error: any) {
      console.error("[Track Certification] Error:", error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/certifications/lba/complete", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { attemptId } = req.body;
      const LBA_CERT_EXAM_ID = "quiz-lba-certification";
      const LBA_PASSING_SCORE = 80;

      if (!attemptId || typeof attemptId !== "string") {
        return res.status(400).json({ success: false, error: "Missing attemptId — complete the certification exam first" });
      }

      const [attempt] = await db.select()
        .from(quizAttempts)
        .where(and(
          eq(quizAttempts.id, attemptId),
          eq(quizAttempts.userId, userId),
          eq(quizAttempts.quizId, LBA_CERT_EXAM_ID),
        ))
        .limit(1);

      if (!attempt) {
        return res.status(404).json({ success: false, error: "Exam attempt not found or does not belong to you" });
      }

      if (!attempt.completedAt) {
        return res.status(400).json({ success: false, error: "Exam attempt is not yet completed" });
      }

      const score = attempt.percentage ?? 0;

      const existingCerts = await db.select()
        .from(trainingCertifications)
        .where(and(
          eq(trainingCertifications.userId, userId),
          eq(trainingCertifications.referenceId, LBA_CERT_EXAM_ID),
          eq(trainingCertifications.status, "passed"),
        ))
        .limit(1);

      if (existingCerts.length > 0) {
        return res.json({
          success: true,
          alreadyCertified: true,
          certification: existingCerts[0],
          message: "You are already certified as an FFPMA LBA Practitioner.",
        });
      }

      const LBA_TRACK_ID = "track-lba-practitioner";
      const requiredModules = await db.select()
        .from(trackModules)
        .where(and(
          eq(trackModules.trackId, LBA_TRACK_ID),
          eq(trackModules.isRequired, true),
        ));

      const incompleteModules: string[] = [];
      for (const tm of requiredModules) {
        const requiredQuizzes = await db.select()
          .from(moduleQuizzes)
          .where(and(
            eq(moduleQuizzes.moduleId, tm.moduleId),
            eq(moduleQuizzes.isRequired, true),
          ));

        for (const mq of requiredQuizzes) {
          const allAttempts = await db.select()
            .from(quizAttempts)
            .where(and(
              eq(quizAttempts.userId, userId),
              eq(quizAttempts.quizId, mq.quizId),
            ));

          const hasPassed = allAttempts.some(a => a.completedAt && (a.percentage ?? 0) >= 80);
          if (!hasPassed) {
            incompleteModules.push(tm.moduleId);
            break;
          }
        }
      }

      if (incompleteModules.length > 0) {
        return res.status(400).json({
          success: false,
          error: `You must complete all ${requiredModules.length} LBA modules with passing quiz scores before taking the certification exam.`,
          incompleteModules,
        });
      }

      const existingForAttempt = await db.select()
        .from(trainingCertifications)
        .where(and(
          eq(trainingCertifications.userId, userId),
          eq(trainingCertifications.referenceId, LBA_CERT_EXAM_ID),
        ));

      const alreadyProcessed = existingForAttempt.some(
        (c: any) => c.metadata && (c.metadata as any).attemptId === attemptId
      );
      if (alreadyProcessed) {
        const existing = existingForAttempt.find(
          (c: any) => c.metadata && (c.metadata as any).attemptId === attemptId
        );
        return res.json({
          success: true,
          passed: existing?.status === "passed",
          certification: existing,
          message: "This exam attempt has already been processed.",
        });
      }

      const priorAttempts = await db.select()
        .from(quizAttempts)
        .where(and(
          eq(quizAttempts.userId, userId),
          eq(quizAttempts.quizId, LBA_CERT_EXAM_ID),
        ));

      if (priorAttempts.length > 3) {
        return res.status(400).json({
          success: false,
          error: "Maximum attempts (3) reached for the LBA Certification Exam.",
        });
      }

      const passed = score >= LBA_PASSING_SCORE;
      const certNumber = passed
        ? `FFPMA-LBA-${String(Date.now()).slice(-8)}-${String(priorAttempts.length).padStart(4, "0")}`
        : null;
      const verificationCode = passed
        ? `LBA${Math.random().toString(36).substring(2, 10).toUpperCase()}`
        : null;

      const [certification] = await db.insert(trainingCertifications).values({
        userId,
        certificationType: "specialist",
        referenceId: LBA_CERT_EXAM_ID,
        referenceTitle: "FFPMA Live Blood Analysis Practitioner",
        status: passed ? "passed" : "failed",
        score,
        passingScore: LBA_PASSING_SCORE,
        attemptsUsed: priorAttempts.length,
        maxAttempts: 3,
        certificateNumber: certNumber,
        verificationCode,
        issuedAt: passed ? new Date() : null,
        expiresAt: passed ? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) : null,
        metadata: { trackId: "track-lba-practitioner", examId: LBA_CERT_EXAM_ID, attemptId },
      }).returning();

      res.json({
        success: true,
        passed,
        certification,
        message: passed
          ? `Congratulations! You have earned your FFPMA LBA Practitioner Certification. Certificate #${certNumber}`
          : `Score: ${score}%. Passing score is ${LBA_PASSING_SCORE}%. You have ${3 - priorAttempts.length} attempt(s) remaining.`,
      });
    } catch (error: any) {
      console.error("[LBA Certification] Error:", error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get("/api/my/progress", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }
      const contentType = req.query.type as string || "module";
      const progress = await storage.getUserProgressByType(userId, contentType);
      res.json(progress);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/my/progress/:contentType/:contentId", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }
      const progress = await storage.getUserProgress(userId, req.params.contentType, req.params.contentId);
      if (!progress) {
        return res.json({ status: "not_started", progressPercent: 0 });
      }
      res.json(progress);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/my/progress", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }
      const partialSchema = insertUserProgressSchema.partial().required({ contentType: true, contentId: true });
      const parsed = partialSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid request body", details: parsed.error.errors });
      }
      const { contentType, contentId, status, progressPercent, timeSpent, notes } = parsed.data;
      const progress = await storage.upsertUserProgress({
        userId,
        contentType,
        contentId,
        status: status || "in_progress",
        progressPercent: progressPercent || 0,
        timeSpent,
        notes,
      });
      res.json(progress);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/my/progress/:contentType/:contentId/complete", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }
      const progress = await storage.completeUserProgress(userId, req.params.contentType, req.params.contentId);
      if (!progress) {
        return res.status(404).json({ error: "Progress not found" });
      }
      res.json(progress);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/training/ai-tutor", requireAuth, async (req: Request, res: Response) => {
    try {
      const { question, moduleSlug, moduleTitle } = req.body;

      if (!question || typeof question !== 'string') {
        return res.status(400).json({ error: "Question is required" });
      }

      const openai = createOpenAIClient();

      const completion = await openai.chat.completions.create({
        model: 'gpt-4o',
        messages: [
          {
            role: 'system',
            content: `You are ALLIO, the AI tutor for Forgotten Formula PMA's healing education platform. You help members understand health and wellness concepts with warmth, clarity, and wisdom.

Your teaching style:
- Warm but not saccharine
- Knowledgeable but not condescending
- Use simple analogies to explain complex concepts
- Always emphasize the body's innate healing wisdom
- Reference natural healing approaches over synthetic solutions

${moduleTitle ? `The member is studying: "${moduleTitle}"` : ''}

Keep responses helpful, educational, and under 300 words. End with encouragement or a thought-provoking follow-up question when appropriate.`
          },
          {
            role: 'user',
            content: question
          }
        ],
        max_tokens: 500,
        temperature: 0.7
      });

      const answer = completion.choices[0]?.message?.content || 'I apologize, but I was unable to formulate a response. Please try asking your question in a different way.';

      res.json({ answer, modelUsed: 'ALLIO (GPT-4o)' });
    } catch (error: any) {
      console.error('[AI Tutor] Error:', error.message);
      res.status(500).json({ error: "Failed to get AI response. Please try again." });
    }
  });

  app.get("/api/training/modules/:moduleId/quiz", requireAuth, async (req: Request, res: Response) => {
    try {
      const quiz = await storage.getQuizByModuleId(req.params.moduleId);
      if (!quiz) {
        return res.status(404).json({ error: "No quiz found for this module" });
      }
      const questions = await storage.getQuizQuestions(quiz.id);
      res.json({ quiz, questions });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/documents", requireAuth, async (req: Request, res: Response) => {
    try {
      const documents = await storage.getDriveDocuments();
      res.json(documents);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/quizzes", async (req: Request, res: Response) => {
    try {
      const quizzes = await storage.getQuizzes();
      res.json(quizzes);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/quizzes/:slug", async (req: Request, res: Response) => {
    try {
      const quiz = await storage.getQuizBySlug(req.params.slug);
      if (!quiz) {
        return res.status(404).json({ error: "Quiz not found" });
      }
      const questions = await storage.getQuizQuestions(quiz.id);
      const quizWithCount = { ...quiz, questionsCount: questions.length };
      res.json({ quiz: quizWithCount, questions });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/quizzes/:quizId/attempts", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      const quizId = req.params.quizId;

      const attempt = await storage.createQuizAttempt({
        userId,
        quizId,
      });
      res.status(201).json(attempt);
    } catch (error: any) {
      console.error("Error creating quiz attempt:", error);
      res.status(500).json({ error: "Failed to start quiz" });
    }
  });

  const quizSubmitSchema = z.object({
    responses: z.array(z.object({
      questionId: z.string(),
      selectedAnswerId: z.string(),
    })),
  });

  app.post("/api/quizzes/attempts/:attemptId/submit", requireAuth, async (req: Request, res: Response) => {
    try {
      const { attemptId } = req.params;
      const userId = req.user?.id as string;

      const parseResult = quizSubmitSchema.safeParse(req.body);
      if (!parseResult.success) {
        return res.status(400).json({ error: "Invalid request body", details: parseResult.error.errors });
      }
      const { responses } = parseResult.data;

      const attempt = await storage.getQuizAttempt(attemptId);
      if (!attempt) {
        return res.status(404).json({ error: "Attempt not found" });
      }

      if (attempt.userId !== userId) {
        return res.status(403).json({ error: "You are not authorized to submit this quiz attempt" });
      }

      if (attempt.completedAt) {
        return res.status(400).json({ error: "This quiz attempt has already been submitted" });
      }

      const quiz = await storage.getQuiz(attempt.quizId);
      if (!quiz) {
        return res.status(404).json({ error: "Quiz not found" });
      }

      const questions = await storage.getQuizQuestions(attempt.quizId);
      const questionMap = new Map(questions.map(q => [q.id, q]));

      for (const response of responses) {
        if (!questionMap.has(response.questionId)) {
          return res.status(400).json({ error: `Question ${response.questionId} does not belong to this quiz` });
        }
      }

      let score = 0;
      let maxScore = 0;

      for (const response of responses) {
        const question = questionMap.get(response.questionId);
        if (!question) continue;

        const correctAnswer = question.answers.find(a => a.isCorrect);
        const points = question.points;

        maxScore += points;
        const isCorrect = correctAnswer?.id === response.selectedAnswerId;
        const pointsEarned = isCorrect ? points : 0;
        score += pointsEarned;

        await storage.createQuizResponse({
          attemptId,
          questionId: response.questionId,
          selectedAnswerId: response.selectedAnswerId,
          isCorrect,
          pointsEarned,
        });
      }

      const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
      const passed = percentage >= (quiz.passingScore || 70);

      const updatedAttempt = await storage.updateQuizAttempt(attemptId, {
        score,
        maxScore,
        percentage,
        passed,
        completedAt: new Date(),
      });

      if (passed) {
        const userId = req.user?.id as string;
        if (userId) {
          notificationService.createForUser(
            userId,
            'training_milestone',
            'Quiz Passed!',
            `Congratulations! You passed "${quiz.title}" with a score of ${percentage}%.`,
            { quizId: quiz.id, score: percentage }
          ).catch(() => {});
        }
      }

      res.json({
        attempt: updatedAttempt,
        score,
        maxScore,
        percentage,
        passed,
        passingScore: quiz.passingScore,
      });
    } catch (error: any) {
      console.error("Error submitting quiz:", error);
      res.status(500).json({ error: "Failed to submit quiz" });
    }
  });

  app.get("/api/my-quiz-attempts", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      const quizId = req.query.quizId as string | undefined;
      const attempts = await storage.getQuizAttempts(userId, quizId);
      res.json(attempts);
    } catch (error: any) {
      console.error("Error fetching quiz attempts:", error);
      res.status(500).json({ error: "Failed to fetch attempts" });
    }
  });

  app.post("/api/training/modules", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { title, slug, description, category, difficulty, duration, roleAccess } = req.body;
      if (!title || !slug) return res.status(400).json({ error: "title and slug are required" });
      const [mod] = await db.insert(trainingModules).values({
        title, slug, description, category, difficulty, duration, roleAccess,
      }).returning();
      triggerAsyncIngest("training_modules", String(mod.id));
      res.status(201).json(mod);
    } catch (error: any) {
      console.error("[Training] Create module error:", error);
      res.status(500).json({ error: "Failed to create training module" });
    }
  });

  app.put("/api/training/modules/:id", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const [updated] = await db.update(trainingModules)
        .set(updates)
        .where(eq(trainingModules.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: "Module not found" });
      triggerAsyncIngest("training_modules", String(updated.id));
      res.json(updated);
    } catch (error: any) {
      console.error("[Training] Update module error:", error);
      res.status(500).json({ error: "Failed to update training module" });
    }
  });

  app.post("/api/training/knowledge", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { title, summary, content, category, sourceDocument, tags, relatedProducts, relatedGenes } = req.body;
      if (!title || !content) return res.status(400).json({ error: "title and content are required" });
      const [entry] = await db.insert(dianeKnowledge).values({
        title, summary, content, category: category || "general",
        sourceDocument, tags, relatedProducts, relatedGenes, isActive: true,
      }).returning();
      triggerAsyncIngest("diane_knowledge", String(entry.id));
      res.status(201).json(entry);
    } catch (error: any) {
      console.error("[Training] Create knowledge error:", error);
      res.status(500).json({ error: "Failed to create knowledge entry" });
    }
  });

  app.put("/api/training/knowledge/:id", requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const numId = parseInt(req.params.id, 10);
      if (isNaN(numId)) return res.status(400).json({ error: "Invalid ID" });
      const updates = req.body;
      const [updated] = await db.update(dianeKnowledge)
        .set(updates)
        .where(eq(dianeKnowledge.id, numId))
        .returning();
      if (!updated) return res.status(404).json({ error: "Knowledge entry not found" });
      triggerAsyncIngest("diane_knowledge", String(updated.id));
      res.json(updated);
    } catch (error: any) {
      console.error("[Training] Update knowledge error:", error);
      res.status(500).json({ error: "Failed to update knowledge entry" });
    }
  });
}
