/**
 * Integration test for the 5-step PMA filing wizard.
 *
 * Walks: wizard/start → wizard/step (×5) → generate-documents → wizard/submit.
 * Asserts that:
 *   - pma_filing_steps rows are created and ultimately all marked `completed`
 *   - pmas.articlesOfAssociation and pmas.bylaws JSONB are written
 *   - pma_documents rows for `articles` and `bylaws` are inserted
 *   - The auto-email side-effect fires (mocked sendEmail) when both
 *     Articles + Bylaws are generated AND principalOfficerEmail is set.
 *
 * Runs against an ephemeral test database (DATABASE_URL or
 * TEST_DATABASE_URL). Skips if neither is set.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express, { type Express } from "express";
import request from "supertest";
import { eq, like } from "drizzle-orm";

// Honor TEST_DATABASE_URL by mapping it onto DATABASE_URL before db.ts loads.
if (!process.env.DATABASE_URL && process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}

// --- Mock the AI document generators so the test stays hermetic. -----------
const FAKE_ARTICLES = "ARTICLES OF ASSOCIATION — TEST FIXTURE BODY";
const FAKE_BYLAWS = "BYLAWS — TEST FIXTURE BODY";

vi.mock("../artifacts/api-server/src/services/pma-document-generator", async () => {
  const actual = await vi.importActual<
    typeof import("../artifacts/api-server/src/services/pma-document-generator")
  >("../artifacts/api-server/src/services/pma-document-generator");
  return {
    ...actual,
    generateArticlesOfAssociation: vi.fn(async () => FAKE_ARTICLES),
    generateBylaws: vi.fn(async () => FAKE_BYLAWS),
  };
});

// --- Mock sendEmail so we can assert the auto-email side-effect. -----------
const sendEmailMock = vi.fn(async () => ({ success: true, messageId: "mock-1" }));
vi.mock("../artifacts/api-server/src/services/gmail", () => ({
  sendEmail: sendEmailMock,
}));

// Imports MUST come after vi.mock declarations.
const { db } = await import("../artifacts/api-server/src/db");
const { pmas, pmaDocuments, pmaFilingSteps } = await import("@shared/schema");
const { registerPmaPortalRoutes } = await import(
  "../artifacts/api-server/src/routes/pma-portal-routes"
);

const TEST_CLINIC_PREFIX = "__wizardtest__";
const TEST_CLINIC_NAME = `${TEST_CLINIC_PREFIX}${Date.now()}`;

function makeApp(): Express {
  const app = express();
  app.use(express.json());
  registerPmaPortalRoutes(app);
  return app;
}

const skip = !process.env.DATABASE_URL && !process.env.TEST_DATABASE_URL;

describe.skipIf(skip)("PMA filing wizard — full 5-step lifecycle", () => {
  let app: Express;
  let pmaId: number;
  let portalToken: string;

  beforeAll(() => {
    app = makeApp();
  });

  afterAll(async () => {
    // Best-effort cleanup of any rows this test created (cascades to
    // pma_documents and pma_filing_steps via FK ON DELETE CASCADE).
    try {
      await db.delete(pmas).where(like(pmas.name, `${TEST_CLINIC_PREFIX}%`));
    } catch {
      /* ignore */
    }
    // NOTE: deliberately do NOT call pool.end() here — the pg Pool from
    // db.ts is shared with any other test in the same worker, and ending
    // it would break those.
  });

  it("walks start → 5×step → generate-documents (with auto-email) → submit", async () => {
    // 1) START — creates a brand-new PMA + 5 pending filing steps.
    const startRes = await request(app)
      .post("/api/pma-portal/wizard/start")
      .send({ clinicName: TEST_CLINIC_NAME, state: "California", city: "Santa Monica" });
    expect(startRes.status).toBe(200);
    expect(startRes.body.pma).toBeDefined();
    expect(startRes.body.portalToken).toBeTruthy();
    pmaId = startRes.body.pma.id;
    portalToken = startRes.body.portalToken;
    expect(startRes.body.filingSteps).toHaveLength(5);
    expect(startRes.body.filingSteps.every((s: any) => s.status === "pending")).toBe(true);

    const principalOfficerEmail = "trustee@example-pma-test.local";

    // 2) STEP 1..5 — save form data on each step.
    const stepPayloads: Array<Record<string, unknown>> = [
      {
        clinicName: TEST_CLINIC_NAME,
        clinicState: "California",
        clinicCity: "Santa Monica",
        clinicAddress: "123 Test Lane",
        clinicZip: "90401",
        clinicType: "Holistic Health",
      },
      {
        principalOfficerName: "Jane Trustee",
        principalOfficerTitle: "Trustee",
        principalOfficerEmail,
      },
      {
        meetingFrequency: "Monthly",
        votingRights: "One vote per officer",
        membershipRequirements: "Application + dues",
      },
      { documentsReviewed: true },
      { einPlanned: true },
    ];

    for (let i = 0; i < 5; i++) {
      const r = await request(app)
        .post("/api/pma-portal/wizard/step")
        .set("x-portal-token", portalToken)
        .send({ pmaId, step: i + 1, formData: stepPayloads[i], status: "completed" });
      expect(r.status).toBe(200);
      expect(r.body.success).toBe(true);
      expect(r.body.step).toBe(i + 1);
      const stepRow = r.body.filingSteps.find((s: any) => s.step === i + 1);
      expect(stepRow.status).toBe("completed");
    }

    // 3) GENERATE-DOCUMENTS — writes Articles + Bylaws to both pmas JSONB
    //    and pma_documents, AND triggers the auto-email path.
    const genRes = await request(app)
      .post("/api/portal/generate-documents")
      .set("x-portal-token", portalToken)
      .send({
        pmaId,
        formData: {
          ...stepPayloads[0],
          ...stepPayloads[1],
          ...stepPayloads[2],
        },
      });
    expect(genRes.status).toBe(200);
    expect(genRes.body.articles).toBe(FAKE_ARTICLES);
    expect(genRes.body.bylaws).toBe(FAKE_BYLAWS);
    expect(genRes.body.partial).toBe(false);

    // pmas row JSONB now holds the generated docs.
    const [pmaRow] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
    expect(pmaRow.articlesOfAssociation).toBe(FAKE_ARTICLES);
    expect(pmaRow.bylaws).toBe(FAKE_BYLAWS);

    // pma_documents has both an `articles` and `bylaws` row.
    const docRows = await db
      .select()
      .from(pmaDocuments)
      .where(eq(pmaDocuments.pmaId, pmaId));
    const byType = Object.fromEntries(docRows.map((d) => [d.type, d]));
    expect(byType.articles?.content).toBe(FAKE_ARTICLES);
    expect(byType.bylaws?.content).toBe(FAKE_BYLAWS);

    // Auto-email is fire-and-forget; wait for it to be invoked.
    await vi.waitFor(() => expect(sendEmailMock).toHaveBeenCalled(), { timeout: 2000 });
    const [recipient, subject, html] = sendEmailMock.mock.calls[0] as [
      string,
      string,
      string,
    ];
    expect(recipient).toBe(principalOfficerEmail);
    expect(subject).toContain("Formation Documents");
    expect(html).toContain("Articles of Association");
    expect(html).toContain("Bylaws");

    // 4) SUBMIT — marks all 5 filing steps `completed` and stamps EIN.
    const submitRes = await request(app)
      .post("/api/pma-portal/wizard/submit")
      .set("x-portal-token", portalToken)
      .send({ pmaId, ein: "12-3456789" });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.success).toBe(true);
    expect(submitRes.body.pma.ein).toBe("12-3456789");
    expect(submitRes.body.pma.status).toBe("submitted");
    expect(submitRes.body.pma.documentsFiledAt).toBeTruthy();

    const allSteps = await db
      .select()
      .from(pmaFilingSteps)
      .where(eq(pmaFilingSteps.pmaId, pmaId));
    expect(allSteps).toHaveLength(5);
    expect(allSteps.every((s) => s.status === "completed")).toBe(true);
    expect(allSteps.every((s) => s.completedAt != null)).toBe(true);
  }, 30_000);
});
