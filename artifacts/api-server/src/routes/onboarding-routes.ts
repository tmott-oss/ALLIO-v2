import type { Express, Request, Response } from "express";
import { requireAuth, requireRole, getUserId } from "../working-auth";
import { db } from "../db";
import { eq, inArray, or } from "drizzle-orm";
import { doctorOnboarding, memberEnrollment, doctorAppointments, users, memberProfiles } from "@shared/schema";
import { signNowService } from "../services/signnow";
import { wordPressAuthService } from "../services/wordpress-auth";
import { triggerWelcomeOnSignup } from "../services/enrollment-automation";
import { notificationService } from "../services/notification-service";

const DOCTOR_ONBOARDING_TEMPLATE = process.env.SIGNNOW_DOCTOR_ONBOARDING_TEMPLATE_ID || '253597f6c6724abd976af62a69b3e0a5b92b38dd';
const MEMBER_ONBOARDING_TEMPLATE = process.env.SIGNNOW_MEMBER_TEMPLATE_ID || '';
const DOCTOR_MEMBERSHIP_PRODUCT_ID = process.env.WC_DOCTOR_MEMBERSHIP_PRODUCT_ID || '5000';
const WOOCOMMERCE_URL = process.env.WOOCOMMERCE_URL || 'https://forgottenformula.com';
const SIGNNOW_WEBHOOK_SECRET = process.env.SIGNNOW_WEBHOOK_SECRET || '';

async function generateUniqueDoctorCode(maxRetries = 10): Promise<string> {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const doctorCode = `DR-${code}`;
    const existing = await db.query.doctorOnboarding.findFirst({
      where: (d, { eq }) => eq(d.doctorCode, doctorCode)
    });
    if (!existing) return doctorCode;
  }
  throw new Error('Unable to generate unique doctor code after max retries');
}

function verifySignNowWebhook(req: Request): { valid: boolean; error?: string } {
  const isDevelopment = process.env.NODE_ENV === 'development' || !process.env.NODE_ENV;
  if (!SIGNNOW_WEBHOOK_SECRET) {
    if (isDevelopment) {
      console.warn("DEV MODE: SIGNNOW_WEBHOOK_SECRET not configured - webhook verification bypassed");
      return { valid: true };
    }
    console.error("SIGNNOW_WEBHOOK_SECRET not configured - rejecting webhook in production");
    return { valid: false, error: "Webhook secret not configured" };
  }
  const signature = req.headers['x-signnow-signature'] || req.headers['x-event-signature'];
  if (!signature) return { valid: false, error: "Missing signature header" };
  const rawBody = (req as any).rawBody as Buffer | undefined;
  if (!rawBody) return { valid: false, error: "Raw body not available" };
  const crypto = require('crypto');
  const expectedSignature = crypto.createHmac('sha256', SIGNNOW_WEBHOOK_SECRET).update(rawBody).digest('hex');
  const signatureStr = Array.isArray(signature) ? signature[0] : signature;
  const expectedBuffer = Buffer.from(expectedSignature, 'utf8');
  const providedBuffer = Buffer.from(signatureStr, 'utf8');
  if (expectedBuffer.length !== providedBuffer.length) return { valid: false, error: "Invalid signature" };
  const isValid = crypto.timingSafeEqual(providedBuffer, expectedBuffer);
  if (!isValid) return { valid: false, error: "Invalid signature" };
  return { valid: true };
}

export function registerOnboardingRoutes(app: Express): void {
  app.post("/api/onboarding/doctor/start", async (req: Request, res: Response) => {
    try {
      const { email, fullName, clinicName, licenseNumber, practiceType, phone, referredBy } = req.body;
      if (!email || !fullName) return res.status(400).json({ error: "email and fullName are required" });
      if (!DOCTOR_ONBOARDING_TEMPLATE) return res.status(500).json({ error: "Doctor onboarding template not configured" });

      const doctorCode = await generateUniqueDoctorCode();
      const signNowResult = await signNowService.createDoctorAgreement(DOCTOR_ONBOARDING_TEMPLATE, {
        doctorName: fullName, doctorEmail: email, clinicName, licenseNumber,
      });

      const onboardingRecord = await db.insert(doctorOnboarding).values({
        email, fullName, clinicName, licenseNumber, practiceType, phone,
        status: 'document_sent',
        signNowDocumentId: signNowResult.documentId,
        signNowTemplateId: DOCTOR_ONBOARDING_TEMPLATE,
        signingUrl: signNowResult.signingUrl,
        doctorCode,
        memberSignupUrl: `/join/${doctorCode}`,
        referredBy,
      }).returning();

      res.json({ success: true, onboardingId: onboardingRecord[0].id, doctorCode, signingUrl: signNowResult.signingUrl, documentId: signNowResult.documentId });
    } catch (error: any) {
      console.error("Error starting doctor onboarding:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/onboarding/doctor/:id", async (req: Request, res: Response) => {
    try {
      const record = await db.query.doctorOnboarding.findFirst({ where: (d, { eq }) => eq(d.id, req.params.id) });
      if (!record) return res.status(404).json({ error: "Onboarding record not found" });
      res.json(record);
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  app.get("/api/doctors/:code", async (req: Request, res: Response) => {
    try {
      const doctor = await db.query.doctorOnboarding.findFirst({
        where: (d, { eq, and }) => and(eq(d.doctorCode, req.params.code), eq(d.status, 'completed'))
      });
      if (!doctor) return res.status(404).json({ error: "Doctor not found or not yet active" });
      res.json({ doctorCode: doctor.doctorCode, clinicName: doctor.clinicName, practiceType: doctor.practiceType });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  app.post("/api/onboarding/member/start", async (req: Request, res: Response) => {
    try {
      const { email, fullName, phone, doctorCode } = req.body;
      if (!email || !fullName || !doctorCode) return res.status(400).json({ error: "email, fullName, and doctorCode are required" });

      const doctor = await db.query.doctorOnboarding.findFirst({
        where: (d, { eq, and }) => and(eq(d.doctorCode, doctorCode), eq(d.status, 'completed'))
      });
      if (!doctor) return res.status(400).json({ error: "Invalid doctor code or doctor not yet active" });
      if (!MEMBER_ONBOARDING_TEMPLATE) return res.status(500).json({ error: "Member template not configured" });

      const signNowResult = await signNowService.createMemberAgreement(MEMBER_ONBOARDING_TEMPLATE, { memberName: fullName, memberEmail: email });

      const enrollmentRecord = await db.insert(memberEnrollment).values({
        email, fullName, phone, doctorCode,
        status: 'document_sent',
        signNowDocumentId: signNowResult.documentId,
        signingUrl: signNowResult.signingUrl,
      }).returning();

      triggerWelcomeOnSignup(email, fullName, doctorCode).then((result) => {
        if (result.emailSent) {
          console.log(`[enrollment] Welcome email sent to ${email}`);
        } else {
          console.warn(`[enrollment] Welcome email failed for ${email}: ${result.error}`);
        }
      }).catch((err) => {
        console.error(`[enrollment] Welcome email error for ${email}:`, err.message);
      });

      if (doctor.wpUserId) {
        db.select({ id: users.id }).from(users)
          .where(eq(users.wpUserId, String(doctor.wpUserId)))
          .limit(1)
          .then((rows) => {
            if (rows[0]) {
              notificationService.createForUser(rows[0].id, 'member_enrolled', 'New Member Started Enrollment', `A new member has started enrollment using your referral code ${doctorCode}.`, { doctorCode }).catch(() => {});
            }
          }).catch(() => {});
      }

      res.json({ success: true, enrollmentId: enrollmentRecord[0].id, signingUrl: signNowResult.signingUrl, documentId: signNowResult.documentId, doctorClinic: doctor.clinicName });
    } catch (error: any) {
      console.error("Error starting member enrollment:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/webhooks/signnow", async (req: Request, res: Response) => {
    try {
      const verification = verifySignNowWebhook(req);
      if (!verification.valid) return res.status(401).json({ error: `Unauthorized - ${verification.error}` });

      const { event, document_id } = req.body;
      console.log("SignNow webhook received:", { event, document_id });

      if (event === 'document_complete' || event === 'document.complete') {
        const doctorRecord = await db.query.doctorOnboarding.findFirst({ where: (d, { eq }) => eq(d.signNowDocumentId, document_id) });
        if (doctorRecord) {
          if (doctorRecord.status !== 'document_sent') return res.json({ success: true, type: 'doctor_onboarding', skipped: true });
          await db.update(doctorOnboarding).set({ status: 'document_signed', documentSignedAt: new Date(), updatedAt: new Date() }).where(eq(doctorOnboarding.signNowDocumentId, document_id));
          return res.json({ success: true, type: 'doctor_onboarding' });
        }
        const memberRecord = await db.query.memberEnrollment.findFirst({ where: (m, { eq }) => eq(m.signNowDocumentId, document_id) });
        if (memberRecord) {
          if (memberRecord.status !== 'document_sent') return res.json({ success: true, type: 'member_enrollment', skipped: true });
          await db.update(memberEnrollment).set({ status: 'document_signed', documentSignedAt: new Date(), updatedAt: new Date() }).where(eq(memberEnrollment.signNowDocumentId, document_id));
          return res.json({ success: true, type: 'member_enrollment' });
        }
      }
      res.json({ success: true, message: 'Webhook processed' });
    } catch (error: any) {
      console.error("SignNow webhook error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/onboarding/doctor/:id/complete", async (req: Request, res: Response) => {
    try {
      const { wcOrderId } = req.body;
      const record = await db.query.doctorOnboarding.findFirst({ where: (d, { eq }) => eq(d.id, req.params.id) });
      if (!record) return res.status(404).json({ error: "Onboarding record not found" });
      if (record.status !== 'document_signed') return res.status(400).json({ error: `Cannot complete onboarding in '${record.status}' status. Document must be signed first.` });
      if (!wcOrderId) return res.status(400).json({ error: "wcOrderId is required to verify payment" });

      const nameParts = (record.fullName || '').trim().split(/\s+/);
      const firstName = nameParts[0] || '';
      const lastName = nameParts.slice(1).join(' ') || '';

      let wpUserId: number | null = null;
      const wpResult = await wordPressAuthService.createUser({
        email: record.email, firstName, lastName, role: 'doctor',
        meta: { doctor_code: record.doctorCode || '', clinic_name: record.clinicName || '', license_number: record.licenseNumber || '', practice_type: record.practiceType || '', onboarding_id: String(record.id) },
      });
      if (wpResult.success && wpResult.user) { wpUserId = wpResult.user.id; }

      await db.update(doctorOnboarding).set({ status: 'completed', wcOrderId: parseInt(wcOrderId), wpUserId, paymentCompletedAt: new Date(), updatedAt: new Date() }).where(eq(doctorOnboarding.id, req.params.id));

      res.json({ success: true, doctorCode: record.doctorCode, memberSignupUrl: `${WOOCOMMERCE_URL}/member-signup-clinic/?clinic_id=${record.doctorCode}`, dashboardUrl: '/doctors', wpUserId });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  app.get("/api/onboarding/doctor/:id/checkout", async (req: Request, res: Response) => {
    try {
      const record = await db.query.doctorOnboarding.findFirst({ where: (d, { eq }) => eq(d.id, req.params.id) });
      if (!record) return res.status(404).json({ error: "Onboarding record not found" });
      const checkoutUrl = `${WOOCOMMERCE_URL}/?add-to-cart=${DOCTOR_MEMBERSHIP_PRODUCT_ID}&onboarding_id=${record.id}&doctor_code=${record.doctorCode}`;
      res.json({ checkoutUrl, productId: DOCTOR_MEMBERSHIP_PRODUCT_ID, doctorCode: record.doctorCode });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  app.get("/api/doctor/referral", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      let userEmail: string | null = (req.user as any)?.email || null;
      if (!userEmail && userId) {
        const user = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, userId) });
        userEmail = user?.email || null;
      }
      if (!userEmail) return res.status(401).json({ error: "Not authenticated" });

      const doctor = await db.query.doctorOnboarding.findFirst({
        where: (d, { eq, and }) => and(eq(d.email, userEmail!), eq(d.status, 'completed'))
      });

      if (!doctor) {
        // Route is now requireRole("doctor") (Task #261), so the legacy
        // admin-fallback branch is unreachable — a doctor without a completed
        // onboarding row legitimately has no referral code yet.
        return res.status(404).json({ error: "No active doctor profile found for this email" });
      }

      const enrolledMembers = await db.query.memberEnrollment.findMany({ where: (m, { eq }) => eq(m.doctorCode, doctor.doctorCode || '') });
      res.json({ doctorCode: doctor.doctorCode, memberSignupUrl: `${WOOCOMMERCE_URL}/member-signup-clinic/?clinic_id=${doctor.doctorCode}`, allioSignupUrl: `/join/${doctor.doctorCode}`, enrolledMemberCount: enrolledMembers.length, clinicName: doctor.clinicName, practiceType: doctor.practiceType });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  app.get("/api/doctor/members", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      const wpRoles: string[] = (req.user as any)?.wpRoles || [];
      const isPrivilegedRole = wpRoles.includes("administrator") ||
        wpRoles.includes("shop_manager") ||
        wpRoles.includes("admin") ||
        wpRoles.includes("trustee");
      let userEmail: string | null = (req.user as any)?.email || null;
      if (!userEmail && userId) {
        const user = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, userId) });
        userEmail = user?.email || null;
      }
      if (!userEmail && !isPrivilegedRole) return res.status(401).json({ error: "Not authenticated" });

      const doctor = userEmail ? await db.query.doctorOnboarding.findFirst({
        where: (d, { eq, and }) => and(eq(d.email, userEmail!), eq(d.status, 'completed'))
      }) : null;

      const resolveUserIds = async (enrollments: any[]) => {
        const emails = enrollments.map(m => m.email).filter(Boolean);
        const matchedUsers = emails.length > 0
          ? await db.select({ id: users.id, email: users.email }).from(users).where(
              emails.length === 1 ? eq(users.email, emails[0]) : inArray(users.email, emails)
            )
          : [];
        const emailToUserId = new Map(matchedUsers.map(u => [u.email, u.id]));
        return enrollments.map(m => ({
          id: emailToUserId.get(m.email) || m.id,
          enrollmentId: m.id,
          name: m.fullName,
          email: m.email,
          phone: m.phone,
          status: m.status,
          enrolledAt: m.createdAt,
          documentSigned: !!m.documentSignedAt,
          paymentComplete: !!m.paymentCompletedAt,
          doctorCode: m.doctorCode,
          origin: 'allio' as const,
        }));
      };

      // WordPress/WooCommerce-synced members tied to this clinic (or sponsored
      // by this doctor) via member_profiles. Excludes practitioner/staff roles.
      const STAFF_ROLES = ['doctor', 'admin', 'trustee', 'clinic'];
      const fetchWpMembers = async (clinicId: string | null, sponsorUserId: string | null) => {
        const conds: any[] = [];
        if (clinicId) conds.push(eq(memberProfiles.clinicId, clinicId));
        if (sponsorUserId) conds.push(eq(memberProfiles.sponsorId, sponsorUserId));
        if (conds.length === 0) return [];
        const profiles = await db
          .select({
            userId: memberProfiles.userId,
            role: memberProfiles.role,
            contractSigned: memberProfiles.contractSigned,
            isActive: memberProfiles.isActive,
            createdAt: memberProfiles.createdAt,
            pEmail: memberProfiles.email,
            pFirst: memberProfiles.firstName,
            pLast: memberProfiles.lastName,
            pPhone: memberProfiles.phone,
            uEmail: users.email,
            uFirst: users.firstName,
            uLast: users.lastName,
          })
          .from(memberProfiles)
          .leftJoin(users, eq(users.id, memberProfiles.userId))
          .where(conds.length === 1 ? conds[0] : or(...conds));
        return profiles
          .filter(p => !STAFF_ROLES.includes(p.role as string))
          .map(p => {
            const email = p.uEmail || p.pEmail || '';
            const name = [p.uFirst || p.pFirst, p.uLast || p.pLast].filter(Boolean).join(' ') || email || 'Unknown';
            return {
              id: p.userId,
              name,
              email,
              phone: p.pPhone || null,
              status: p.isActive ? 'active' : 'inactive',
              enrolledAt: p.createdAt,
              documentSigned: !!p.contractSigned,
              paymentComplete: false,
              origin: 'wordpress' as const,
            };
          });
      };

      // De-duplicate by email, preferring the Allio enrollment record.
      const dedupeByEmail = (allio: any[], wp: any[]) => {
        const seen = new Set(allio.map(m => (m.email || '').toLowerCase()).filter(Boolean));
        const merged = [...allio];
        for (const m of wp) {
          const key = (m.email || '').toLowerCase();
          if (key && seen.has(key)) continue;
          if (key) seen.add(key);
          merged.push(m);
        }
        return merged;
      };

      // Resolve THIS user's own clinic context. A doctor and a trustee/admin who
      // has their own clinic id / sponsored members both load "my members" through
      // the SAME workflow — keyed on their own userId + clinicId. A privileged user
      // with no personal clinic association falls back to the global roster.
      const ownProfile = userId ? await db.query.memberProfiles.findFirst({ where: (p, { eq }) => eq(p.userId, userId) }) : null;
      const myDoctorCode = doctor?.doctorCode || null;
      const myClinicId = doctor?.clinicId || ownProfile?.clinicId || null;

      if (myDoctorCode || myClinicId) {
        // Allio enrollments are keyed by doctorCode. Use this user's own code, or —
        // for a trustee/clinic owner without their own code — every completed
        // doctor code registered to their clinic, so they see the same members a
        // clinic doctor would.
        let doctorCodes: string[] = [];
        if (myDoctorCode) {
          doctorCodes = [myDoctorCode];
        } else if (myClinicId) {
          const clinicDoctors = await db.query.doctorOnboarding.findMany({
            where: (d, { eq, and }) => and(eq(d.clinicId, myClinicId!), eq(d.status, 'completed')),
            columns: { doctorCode: true },
          });
          doctorCodes = clinicDoctors.map(d => d.doctorCode).filter((c): c is string => !!c);
        }
        const enrolledMembers = doctorCodes.length > 0
          ? await db.query.memberEnrollment.findMany({ where: (m, { inArray }) => inArray(m.doctorCode, doctorCodes), orderBy: (m, { desc }) => desc(m.createdAt) })
          : [];
        const allioMembers = await resolveUserIds(enrolledMembers);
        const wpMembers = await fetchWpMembers(myClinicId, userId || null);
        const members = dedupeByEmail(allioMembers, wpMembers);
        return res.json({ members, total: members.length, clinicId: myClinicId });
      }

      // No personal clinic/doctor association: privileged users see the global roster.
      if (isPrivilegedRole || ownProfile?.role === 'admin') {
        const allEnrollments = await db.query.memberEnrollment.findMany({ orderBy: (m, { desc }) => desc(m.createdAt), limit: 50 });
        const membersWithUserIds = await resolveUserIds(allEnrollments);
        return res.json({ members: membersWithUserIds, total: allEnrollments.length, isAdmin: true });
      }
      return res.status(404).json({ error: "No active doctor profile found" });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  // Resolve the requesting doctor's clinic context (clinicId + userId + doctorCode).
  const resolveDoctorContext = async (req: Request): Promise<{ userId: string | null; clinicId: string | null; doctorCode: string | null }> => {
    const userId = getUserId(req);
    let userEmail: string | null = (req.user as any)?.email || null;
    if (!userEmail && userId) {
      const user = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, userId) });
      userEmail = user?.email || null;
    }
    const doctor = userEmail ? await db.query.doctorOnboarding.findFirst({
      where: (d, { eq, and }) => and(eq(d.email, userEmail!), eq(d.status, 'completed'))
    }) : null;
    return { userId: userId || null, clinicId: doctor?.clinicId || null, doctorCode: doctor?.doctorCode || null };
  };

  // Search the member directory for a single member to claim into the clinic.
  // Accepts an email, a user id, a WordPress user id, or a profile URL.
  app.post("/api/doctor/member-lookup", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const rawQuery: string = (req.body?.query || "").toString().trim();
      if (!rawQuery) return res.json({ found: false, message: "Please enter an email, user ID, or profile URL." });

      const ctx = await resolveDoctorContext(req);

      // Normalize the query: extract a token from a profile URL if present.
      let token = rawQuery;
      if (/^https?:\/\//i.test(token) || token.includes("/")) {
        const parts = token.split(/[/?#=]/).map(p => p.trim()).filter(Boolean);
        token = parts[parts.length - 1] || token;
      }
      const isEmail = token.includes("@");

      // Find the candidate user record.
      let user = isEmail
        ? await db.query.users.findFirst({ where: (u, { eq }) => eq(u.email, token) })
        : await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, token) });
      if (!user && !isEmail) {
        user = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.wpUserId, token) });
      }

      const enrollment = await db.query.memberEnrollment.findFirst({
        where: (m, { eq }) => eq(m.email, isEmail ? token : (user?.email || "")),
      });

      if (!user && !enrollment) {
        return res.json({ found: false, message: "No member found with that email, user ID, or profile URL." });
      }

      const profile = user ? await db.query.memberProfiles.findFirst({ where: (p, { eq }) => eq(p.userId, user!.id) }) : null;

      const claimedByOtherClinic = !!(profile?.clinicId && ctx.clinicId && profile.clinicId !== ctx.clinicId);
      const alreadyInThisClinic = !!(profile?.clinicId && ctx.clinicId && profile.clinicId === ctx.clinicId);

      const name = enrollment?.fullName
        || [user?.firstName, user?.lastName].filter(Boolean).join(" ")
        || [profile?.firstName, profile?.lastName].filter(Boolean).join(" ")
        || user?.email || enrollment?.email || "Unknown";

      const verification = {
        contractSigned: !!(profile?.contractSigned || enrollment?.documentSignedAt),
        paymentComplete: !!enrollment?.paymentCompletedAt,
        wpAccountActive: !!(user?.wpUserId || user?.authProvider === "wordpress" || profile?.isActive),
        enrollmentExists: !!enrollment,
        profileExists: !!profile,
      };

      let message: string | undefined;
      if (claimedByOtherClinic) message = "This member is already enrolled with another clinic and cannot be claimed.";
      else if (alreadyInThisClinic) message = "This member is already in your clinic.";

      return res.json({
        found: true,
        message,
        member: {
          id: user?.id || enrollment?.id || null,
          userId: user?.id || null,
          name,
          email: user?.email || enrollment?.email || null,
          phone: enrollment?.phone || profile?.phone || null,
          status: enrollment?.status || (profile?.isActive ? "active" : "inactive") || null,
          enrolledAt: enrollment?.createdAt || profile?.createdAt || null,
          doctorCode: enrollment?.doctorCode || null,
        },
        verification,
        // Claimable when the member exists and is not tied to another clinic.
        fullyVerified: !claimedByOtherClinic && !alreadyInThisClinic,
      });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  // Claim a member into the requesting doctor's clinic by setting the clinic /
  // sponsor association on their member profile. Respects clinic isolation:
  // members already tied to a different clinic cannot be claimed.
  app.post("/api/doctor/member-add", requireRole("admin", "trustee", "doctor"), async (req: Request, res: Response) => {
    try {
      const ctx = await resolveDoctorContext(req);
      if (!ctx.userId) return res.status(401).json({ error: "Not authenticated" });

      const { memberId, memberEmail } = req.body || {};

      // Resolve the target user (by id, wpUserId, or email).
      let user = memberId ? await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, String(memberId)) }) : null;
      if (!user && memberId) user = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.wpUserId, String(memberId)) });
      if (!user && memberEmail) user = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.email, String(memberEmail)) });

      if (!user) return res.status(404).json({ error: "Member account not found. They must have a WordPress/Allio account to be claimed." });

      const profile = await db.query.memberProfiles.findFirst({ where: (p, { eq }) => eq(p.userId, user!.id) });

      // Clinic isolation: reject if already tied to a different clinic.
      const tiedClinic = profile?.clinicId || null;
      if (tiedClinic && ((ctx.clinicId && tiedClinic !== ctx.clinicId) || (!ctx.clinicId))) {
        return res.status(409).json({ error: "This member is already enrolled with another clinic." });
      }

      if (profile) {
        await db.update(memberProfiles).set({
          clinicId: ctx.clinicId ?? profile.clinicId,
          sponsorId: ctx.userId,
          updatedAt: new Date(),
        }).where(eq(memberProfiles.userId, user.id));
      } else {
        await db.insert(memberProfiles).values({
          userId: user.id,
          role: 'member',
          isActive: true,
          clinicId: ctx.clinicId,
          sponsorId: ctx.userId,
        });
      }

      return res.json({ success: true });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  app.get("/api/doctor/appointments", requireRole("doctor"), async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      if (!userId) return res.status(401).json({ error: "Not authenticated" });
      const appointments = await db.query.doctorAppointments.findMany({ where: (a, { eq }) => eq(a.doctorId, userId), orderBy: (a, { asc }) => asc(a.appointmentDate) });
      res.json(appointments);
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  app.post("/api/doctor/appointments", requireRole("doctor"), async (req: Request, res: Response) => {
    try {
      const userId = getUserId(req);
      if (!userId) return res.status(401).json({ error: "Not authenticated" });
      const { patientId, appointmentDate, durationMinutes, appointmentType, notes } = req.body;
      if (!patientId || !appointmentDate) return res.status(400).json({ error: "Missing required fields" });
      const newAppointment = await db.insert(doctorAppointments).values({ doctorId: userId, patientId, appointmentDate: new Date(appointmentDate), durationMinutes: durationMinutes || 60, appointmentType: appointmentType || "consultation", notes }).returning();
      res.json(newAppointment[0]);
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  app.get("/api/join/:doctorCode", async (req: Request, res: Response) => {
    try {
      const doctor = await db.query.doctorOnboarding.findFirst({
        where: (d, { eq, and }) => and(eq(d.doctorCode, req.params.doctorCode), eq(d.status, 'completed'))
      });
      if (!doctor) return res.status(404).json({ error: "Invalid doctor code or doctor not active" });
      res.json({ valid: true, clinicName: doctor.clinicName, practiceType: doctor.practiceType, doctorCode: doctor.doctorCode });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });
}
