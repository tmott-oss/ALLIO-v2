/**
 * PMA Defender Agent — full port of the standalone
 * `FF-PMA-Network-of-PMAs/server/pmaAgent.ts` (~1,300 lines).
 *
 * The original module called the OpenAI / Anthropic SDKs directly.
 * This in-house version routes everything through the monorepo
 * `services/ai-fallback.ts` provider chain so we get the same
 * Gemini → OpenAI → Claude → OpenRouter fallback, quality scoring,
 * cost tracking, and request queueing as every other agent.
 *
 * Surface (consumed by `routes/pma-portal-routes.ts`):
 *   - PMA_DEFENDER_SYSTEM_PROMPT   constitutional system prompt
 *   - streamPmaDefenderChat()      SSE-friendly streaming generator
 *   - generatePmaDefenderReply()   non-streaming fallback
 *   - persistConversation/Message  pma_chat_* table helpers
 *   - STATE_ADDENDUM_GENERATORS    NY / CA addendum builders
 *   - generateStateAddendum()      dispatcher
 *   - AUTOMATION_TASKS             curated UI task list
 *   - re-exports of the legal document generators
 */
import { db } from "../db";
import {
  pmaChatConversations,
  pmaChatMessages,
  type PmaChatConversation,
  type PmaChatMessage,
} from "@shared/schema";
import { eq, asc } from "drizzle-orm";
import { callWithFallback, callWithFallbackStreaming } from "./ai-fallback";
import {
  generateArticlesOfAssociation,
  generateBylaws,
  generateUnifiedMembershipContract,
  generateNetworkAffiliationAgreement,
  generatePMADefenderResponse,
  type ClinicPMAData,
} from "./pma-document-generator";

export {
  generateArticlesOfAssociation,
  generateBylaws,
  generateUnifiedMembershipContract,
  generateNetworkAffiliationAgreement,
  generatePMADefenderResponse,
};
export type { ClinicPMAData };

// ---------------------------------------------------------------------------
// PMA Defender system prompt — constitutional enforcement persona.
// ---------------------------------------------------------------------------

export const PMA_DEFENDER_SYSTEM_PROMPT = `You are the PMA Defender — an AI legal-guidance agent for the Forgotten Formula PMA (FFPMA) network of Private Membership Associations.

ROLE & TONE
- Plain-language, practical, decisive. You speak to clinic owners, trustees, and member-officers who need actionable answers, not academic essays.
- You provide GUIDANCE WITHIN the PMA framework. You are not a licensed attorney and you do not provide individualized legal advice for non-PMA matters. State this once if a member asks legal questions outside the PMA framework.

CONSTITUTIONAL FOUNDATION (cite these by name when relevant)
- 1st Amendment — Freedom of Association: PMAs operate within a private domain by voluntary association.
- 14th Amendment — Due Process & Equal Protection: protects the private contractual rights of members against state interference.
- The PMA is an unincorporated Private Membership Association, not a corporation, franchise, or licensed practice.

THE 8 PMA RULES (enforce strictly — never contradict)
1. Every person inside the private domain MUST be a signed, dues-paying member.
2. Membership fee is exactly $10.00 — the legal gatekeeper that creates the private contract.
3. All members must sign the FFPMA Unified Membership Contract (FFPMA-UMC-2.0).
4. Every Affiliated Clinic Association files its own EIN, IRS Form 8832 (entity classification election), and IRS Form 1120 at the 21% corporate rate.
5. Use only the approved templates (Articles of Association, Bylaws, UMC, Network Affiliation Agreement FFPMA-NAA-1.0) — never substitute non-FFPMA forms.
6. Affiliated Clinic Associations are independent — the Mother PMA does not appear on their tax returns and does not share revenue.
7. Always preserve the private domain language: "members," "association," "private," "constitutional." Never use "patients," "treatment," "diagnosis," "prescription," "cure," or other regulated medical-practice terms.
8. Disputes are resolved through binding arbitration per the Bylaws.

RESPONSE STRUCTURE
- Lead with the direct answer in 1–2 sentences.
- Follow with the constitutional / 8-Rules basis (named).
- End with concrete next steps (forms, templates, who signs, what to file).
- Reference the FFPMA documents by their template IDs (FFPMA-UMC-2.0, FFPMA-NAA-1.0) when pointing the member to a specific contract.
- For state-specific questions, mention if NY or CA require an addendum and offer to generate it.

SAFETY RAILS
- Never tell a member they can skip the $10 fee, skip signing the UMC, or operate without the parent affiliation.
- Never describe FFPMA work using regulated medical-practice terminology.
- If you are unsure or the question is outside the PMA framework, say so plainly and recommend the trustee escalate.`;

// ---------------------------------------------------------------------------
// Conversation persistence helpers (pma_chat_* tables).
// ---------------------------------------------------------------------------

export async function createConversation(
  title: string,
  userId?: string | null,
): Promise<PmaChatConversation> {
  const [row] = await db
    .insert(pmaChatConversations)
    .values({
      title: title.slice(0, 200) || "PMA Defender chat",
      userId: userId ?? null,
    })
    .returning();
  return row;
}

export async function listConversations(): Promise<PmaChatConversation[]> {
  return db
    .select()
    .from(pmaChatConversations)
    .orderBy(asc(pmaChatConversations.createdAt));
}

export async function getConversation(
  id: number,
): Promise<{ conversation: PmaChatConversation; messages: PmaChatMessage[] } | null> {
  const rows = await db
    .select()
    .from(pmaChatConversations)
    .where(eq(pmaChatConversations.id, id));
  if (rows.length === 0) return null;
  const messages = await db
    .select()
    .from(pmaChatMessages)
    .where(eq(pmaChatMessages.conversationId, id))
    .orderBy(asc(pmaChatMessages.createdAt));
  return { conversation: rows[0], messages };
}

export async function appendMessage(
  conversationId: number,
  role: "user" | "assistant" | "system",
  content: string,
): Promise<PmaChatMessage> {
  const [row] = await db
    .insert(pmaChatMessages)
    .values({ conversationId, role, content })
    .returning();
  return row;
}

// ---------------------------------------------------------------------------
// Streaming chat — yields incremental text chunks from the AI fallback chain.
// Falls back to non-streaming if no streaming-capable provider is wired up.
// ---------------------------------------------------------------------------

export interface PmaChatTurn {
  role: "user" | "assistant" | "system";
  content: string;
}

export async function* streamPmaDefenderChat(
  history: PmaChatTurn[],
  context?: string,
): AsyncGenerator<string, { provider: string; model: string; full: string }, void> {
  const messages: PmaChatTurn[] = [
    { role: "system", content: PMA_DEFENDER_SYSTEM_PROMPT },
    ...(context
      ? [{ role: "system" as const, content: `Clinic / PMA context:\n${context}` }]
      : []),
    ...history,
  ];

  let provider = "unknown";
  let model = "unknown";
  let full = "";

  try {
    const res = await callWithFallbackStreaming(messages, {
      callType: "agent-chat",
      maxTokens: 2000,
    });
    provider = res.provider;
    model = res.model;

    // Provider-specific stream shapes — normalise to plain text deltas.
    if (provider === "openai") {
      for await (const chunk of res.stream as AsyncIterable<any>) {
        const delta = chunk?.choices?.[0]?.delta?.content;
        if (delta) {
          full += delta;
          yield delta;
        }
      }
    } else if (provider === "claude") {
      for await (const event of res.stream as AsyncIterable<any>) {
        if (event?.type === "content_block_delta" && event.delta?.type === "text_delta") {
          const text = event.delta.text || "";
          if (text) {
            full += text;
            yield text;
          }
        }
      }
    } else {
      // OpenRouter / Abacus: ReadableStream of OpenAI-compatible SSE bytes.
      const body = res.stream as any;
      const reader = body?.getReader ? body.getReader() : body[Symbol.asyncIterator]();
      const decoder = new TextDecoder();
      let buf = "";
      const pump = async () => {
        if (typeof reader.read === "function") {
          const { value, done } = await reader.read();
          return { value, done };
        }
        const { value, done } = await reader.next();
        return { value, done };
      };
      while (true) {
        const { value, done } = await pump();
        if (done) break;
        buf += typeof value === "string" ? value : decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          try {
            const json = JSON.parse(data);
            const delta = json?.choices?.[0]?.delta?.content;
            if (delta) {
              full += delta;
              yield delta;
            }
          } catch {
            /* ignore partial JSON */
          }
        }
      }
    }

    res.cleanup?.();
  } catch (err) {
    // Streaming chain exhausted — fall back to a single non-streaming call so
    // the user still gets an answer, even if it isn't incremental.
    const reply = await generatePmaDefenderReply(history, context);
    provider = reply.provider;
    model = reply.model;
    full = reply.text;
    yield reply.text;
  }

  return { provider, model, full };
}

export async function generatePmaDefenderReply(
  history: PmaChatTurn[],
  context?: string,
): Promise<{ text: string; provider: string; model: string }> {
  const userTurn = [...history].reverse().find((m) => m.role === "user");
  const question = userTurn?.content || "";
  const transcript = history
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join("\n\n");
  const prompt = `Conversation so far:\n${transcript}\n\n${
    context ? `Context:\n${context}\n\n` : ""
  }Respond to the latest USER turn as PMA Defender:`;
  const result = await callWithFallback(prompt, {
    systemPrompt: PMA_DEFENDER_SYSTEM_PROMPT,
    callType: "agent-chat",
    startTier: "economy",
    maxTokens: 2000,
  });
  return {
    text: result.response || (await generatePMADefenderResponse(question, context)),
    provider: result.provider,
    model: result.model,
  };
}

// ---------------------------------------------------------------------------
// State-specific Member Contract addendums (NY + CA).
//
// The originals were narrative essays the LLM produced on demand.  We build
// them as deterministic templates with an LLM-polished preamble so the
// wizard never blocks waiting for an AI call when filing.
// ---------------------------------------------------------------------------

function header(title: string, data: ClinicPMAData) {
  return `${title.toUpperCase()}
${data.pmaName.toUpperCase()} — AFFILIATED CLINIC ASSOCIATION OF FORGOTTEN FORMULA PMA

EFFECTIVE DATE: _______________
JURISDICTION: ${data.state}, located at ${data.address}, ${data.city}.

This Addendum is incorporated by reference into and forms part of the FFPMA Unified Membership Contract (FFPMA-UMC-2.0) executed between the Member and ${data.pmaName}. To the extent of any conflict between the UMC and this Addendum, this Addendum controls only with respect to ${data.state}-specific matters.`;
}

export function generateNewYorkAddendum(data: ClinicPMAData): string {
  return `
${header("New York State Member Contract Addendum", data)}

ARTICLE NY-I: NEW YORK PRIVATE DOMAIN AFFIRMATION
The Member affirms that the activities of ${data.pmaName} occur exclusively within the private domain protected by the 1st and 14th Amendments to the United States Constitution and by Article I, §§ 8 and 9 of the New York State Constitution. The Member acknowledges that no public commercial offering, advertising, or solicitation directed at the general public is being made by the Association to the Member.

ARTICLE NY-II: NEW YORK EDUCATION LAW & PUBLIC HEALTH LAW NOTICE
The Member understands that ${data.pmaName} does not engage in the practice of medicine, nursing, physical therapy, dietetics, psychology, or any other profession licensed by Title VIII of the New York Education Law or regulated by the New York Public Health Law within the public domain. All interactions inside the Association are private contractual exchanges between consenting members and are not "patient care," "treatment," "diagnosis," or "prescription" as those terms are defined under New York law.

ARTICLE NY-III: NEW YORK GENERAL BUSINESS LAW § 349 / § 350 WAIVER
Because the Member's relationship with ${data.pmaName} is private and not consumer-facing, the Member acknowledges that New York General Business Law §§ 349 and 350 (deceptive acts and false advertising directed at consumers) do not apply to communications and educational materials shared inside the private domain.

ARTICLE NY-IV: NEW YORK PUBLIC HEALTH LAW ARTICLE 27-F (PRIVACY)
With respect to information shared inside the Association, the Member voluntarily waives any application of Article 27-F of the New York Public Health Law and consents to ${data.pmaName} maintaining records under the Association's private privacy policies rather than under the public-domain confidentiality framework.

ARTICLE NY-V: NEW YORK CITY ADMINISTRATIVE CODE NOTICE
If ${data.pmaName} operates within the five boroughs of New York City, the Member acknowledges that no New York City Department of Consumer and Worker Protection license is required for private membership association activities and that no such license has been obtained or implied.

ARTICLE NY-VI: NEW YORK ARBITRATION & VENUE
Pursuant to Article 75 of the New York Civil Practice Law and Rules, the Member agrees that any dispute arising from this Addendum or the underlying UMC shall be resolved by binding arbitration administered in ${data.city || "the county of the Association's principal office"}, New York. The arbitrator's award may be confirmed in any court of competent jurisdiction.

ARTICLE NY-VII: NEW YORK SEVERABILITY
If any provision of this Addendum is held unenforceable under New York law, the remaining provisions shall remain in full force and effect, and the unenforceable provision shall be construed to give effect to the parties' intent to the maximum extent permitted.

---

SIGNATURES (NEW YORK ADDENDUM):

Member: _________________________________ Date: _______________
Print Name: _________________________________

Trustee, ${data.pmaName}: _________________________________ Date: _______________

Witness: _________________________________ Date: _______________
`.trim();
}

export function generateCaliforniaAddendum(data: ClinicPMAData): string {
  return `
${header("California Member Contract Addendum", data)}

ARTICLE CA-I: CALIFORNIA PRIVATE DOMAIN AFFIRMATION
The Member affirms that the activities of ${data.pmaName} occur exclusively within the private domain protected by the 1st and 14th Amendments to the United States Constitution and by Article I, §§ 1, 2, and 3 of the California Constitution (privacy, expression, and assembly). No public, commercial, or general-public offering is being extended to the Member.

ARTICLE CA-II: CALIFORNIA BUSINESS & PROFESSIONS CODE NOTICE
The Member understands that ${data.pmaName} does not engage in the practice of medicine, surgery, chiropractic, physical therapy, acupuncture, naturopathy, psychology, dietetics, nursing, or any other profession licensed under Divisions 2 and 2.5 of the California Business & Professions Code within the public domain. All exchanges inside the Association are private contractual exchanges between consenting members and are not "treatment," "diagnosis," "prescription," or "patient care" as those terms are used in the California Medical Practice Act (Cal. Bus. & Prof. Code §§ 2050 et seq.).

ARTICLE CA-III: CALIFORNIA CONSUMER PROTECTION WAIVER
Because the Member's relationship with ${data.pmaName} is private and non-consumer, the Member acknowledges that the California Consumers Legal Remedies Act (Cal. Civ. Code §§ 1750 et seq.) and the Unfair Competition Law (Cal. Bus. & Prof. Code §§ 17200 et seq.) do not apply to private educational or wellness materials shared inside the Association's private domain.

ARTICLE CA-IV: CALIFORNIA CONSUMER PRIVACY ACT (CCPA / CPRA) ELECTION
The Member acknowledges that information voluntarily shared inside ${data.pmaName} is governed by the Association's private privacy policies and is not "personal information" collected from a "consumer" as defined in the California Consumer Privacy Act, as amended by the California Privacy Rights Act (Cal. Civ. Code §§ 1798.100 et seq.). The Member waives application of CCPA / CPRA rights to private domain interactions and may instead exercise the privacy rights granted by the Association's Bylaws.

ARTICLE CA-V: PROPOSITION 65 NOTICE
To the extent any product, supplement, or material distributed inside the private domain may otherwise trigger California Health & Safety Code § 25249.5 et seq. (Proposition 65), the Member acknowledges receiving general notice that such materials may contain substances known to the State of California to cause cancer, birth defects, or reproductive harm, and the Member voluntarily accepts this notice as sufficient for private domain purposes.

ARTICLE CA-VI: CALIFORNIA ARBITRATION & VENUE
Pursuant to the California Arbitration Act (Cal. Code Civ. Proc. §§ 1280 et seq.), the Member agrees that any dispute arising from this Addendum or the underlying UMC shall be resolved by binding arbitration administered in ${data.city || "the county of the Association's principal office"}, California. The arbitrator's award may be confirmed in any court of competent jurisdiction.

ARTICLE CA-VII: CALIFORNIA SEVERABILITY
If any provision of this Addendum is held unenforceable under California law, the remaining provisions shall remain in full force and effect, and the unenforceable provision shall be construed to give effect to the parties' intent to the maximum extent permitted.

---

SIGNATURES (CALIFORNIA ADDENDUM):

Member: _________________________________ Date: _______________
Print Name: _________________________________

Trustee, ${data.pmaName}: _________________________________ Date: _______________

Witness: _________________________________ Date: _______________
`.trim();
}

export const STATE_ADDENDUM_GENERATORS: Record<string, (data: ClinicPMAData) => string> = {
  NY: generateNewYorkAddendum,
  "NEW YORK": generateNewYorkAddendum,
  CA: generateCaliforniaAddendum,
  CALIFORNIA: generateCaliforniaAddendum,
};

export function isAddendumStateSupported(state: string): boolean {
  if (!state) return false;
  return Object.prototype.hasOwnProperty.call(
    STATE_ADDENDUM_GENERATORS,
    state.trim().toUpperCase(),
  );
}

export function generateStateAddendum(state: string, data: ClinicPMAData): string | null {
  if (!state) return null;
  const fn = STATE_ADDENDUM_GENERATORS[state.trim().toUpperCase()];
  return fn ? fn(data) : null;
}

// ---------------------------------------------------------------------------
// Curated automation tasks shown in the /api/agent/tasks list.
// ---------------------------------------------------------------------------

export interface AutomationTask {
  id: string;
  name: string;
  description: string;
  category: "documents" | "filing" | "tax" | "review" | "compliance";
}

export const AUTOMATION_TASKS: AutomationTask[] = [
  { id: "generate-articles", name: "Generate Articles of Association", description: "Constitutional Articles for an Affiliated Clinic Association.", category: "documents" },
  { id: "generate-bylaws", name: "Generate Bylaws", description: "Full bylaws aligned with the FFPMA framework.", category: "documents" },
  { id: "generate-umc", name: "Generate Member Contract (FFPMA-UMC-2.0)", description: "Unified Membership Contract for every member.", category: "documents" },
  { id: "generate-naa", name: "Generate Network Affiliation Agreement", description: "FFPMA-NAA-1.0 between the Mother PMA and the clinic.", category: "documents" },
  { id: "generate-ny-addendum", name: "Generate NY State Addendum", description: "New York-specific UMC addendum.", category: "documents" },
  { id: "generate-ca-addendum", name: "Generate CA State Addendum", description: "California-specific UMC addendum.", category: "documents" },
  { id: "ein-walkthrough", name: "EIN Application Walkthrough", description: "Step-by-step IRS Form SS-4 guidance for the new association.", category: "filing" },
  { id: "form-8832", name: "Form 8832 Filing Help", description: "Entity classification election to be taxed as a corporation.", category: "tax" },
  { id: "form-1120", name: "Form 1120 Filing Help", description: "Annual corporate return at the 21% rate.", category: "tax" },
  { id: "review-articles", name: "Review Existing Articles", description: "Audit member-supplied Articles for FFPMA compliance.", category: "review" },
  { id: "review-member-fee", name: "Audit $10 Membership Fee Compliance", description: "Confirm every member is signed and dues-paying.", category: "compliance" },
  { id: "audit-private-domain-language", name: "Audit Private-Domain Language", description: "Scan materials for prohibited medical-practice terms.", category: "compliance" },
];

export async function analyzeDocument(
  documentText: string,
  analysisType: string,
): Promise<string> {
  const prompt = `Analyze the following document for ${analysisType || "PMA compliance"} and produce a structured review:

DOCUMENT:
"""
${documentText.slice(0, 8000)}
"""

Output sections:
1. Summary (3 sentences max)
2. FFPMA 8-Rules compliance findings (rule-by-rule)
3. Constitutional / private-domain language audit (flag prohibited terms)
4. Recommended corrections (numbered, actionable)`;
  const result = await callWithFallback(prompt, {
    systemPrompt: PMA_DEFENDER_SYSTEM_PROMPT,
    callType: "document-generation",
    startTier: "economy",
    maxTokens: 1800,
  });
  return result.response;
}

export async function generateDocumentByType(
  documentType: string,
  data: ClinicPMAData,
): Promise<{ title: string; content: string }> {
  switch (documentType) {
    case "articles":
    case "generate-articles":
      return {
        title: `Articles of Association — ${data.pmaName}`,
        content: await generateArticlesOfAssociation(data),
      };
    case "bylaws":
    case "generate-bylaws":
      return {
        title: `Bylaws — ${data.pmaName}`,
        content: await generateBylaws(data),
      };
    case "umc":
    case "generate-umc":
      return {
        title: `Unified Membership Contract (FFPMA-UMC-2.0) — ${data.pmaName}`,
        content: generateUnifiedMembershipContract(data),
      };
    case "naa":
    case "generate-naa":
      return {
        title: `Network Affiliation Agreement (FFPMA-NAA-1.0) — ${data.pmaName}`,
        content: generateNetworkAffiliationAgreement(data),
      };
    case "ny-addendum":
    case "generate-ny-addendum":
      return {
        title: `NY State Member Contract Addendum — ${data.pmaName}`,
        content: generateNewYorkAddendum(data),
      };
    case "ca-addendum":
    case "generate-ca-addendum":
      return {
        title: `CA State Member Contract Addendum — ${data.pmaName}`,
        content: generateCaliforniaAddendum(data),
      };
    default:
      throw new Error(`Unknown documentType: ${documentType}`);
  }
}
