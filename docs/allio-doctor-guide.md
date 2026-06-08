# A Doctor's Guide to Allio

**Forgotten Formula PMA — Network Physician Edition**
**Updated:** May 2026 (reflects the shipped app, the 47-agent network, and the
saved-conversation capability)

This guide walks a network physician through Allio: how you get in, the pages you'll
actually use, the AI agents behind them, and how your chats are saved.

---

## 1. Getting in — one login, no passwords

1. **Apply at forgottenformula.com.** Submit a doctor application on the WordPress shop.
2. **Accept the emailed invite.** Once approved, a secure portal invite is emailed. The
   link signs you straight into Allio with your **doctor** role already applied — no
   password screen on that first visit.
3. **Sign your agreement.** Complete the doctor agreement at **`/doctor/signup`** (SignNow).
   The agreement binds to your authenticated identity, so you only ever sign as yourself.

> You hold the **doctor** role. That unlocks the Doctor Portal and the clinical tools
> below. An `administrator` account can see everything; a doctor sees the doctor surfaces.

---

## 2. Your core pages

| Page | What you do there |
|---|---|
| **`/doctors`** — Doctor Portal | Your home: protocols, training, and member management. |
| **`/doctor/signup`** — Agreement | Sign your network physician agreement via SignNow. |
| **`/doctor/downline`** — Referral Network | Track your downline and referral performance. |
| **`/doctor-network`** — Doctor Network | The network-wide doctor view. |
| **`/protocol-assembly`** — Protocol Assembly | Submit a member intake; DR-FORMULA generates a full 90-day 5R protocol. |
| **`/training`** + **`/quizzes`** | Work through the FF PMA 2026 Protocol curriculum and knowledge checks. |
| **`/blood-analysis`** | Upload blood imagery for Vision-AI analysis. |
| **`/vitality-assessment`** | Run a vitality assessment for a member. |

### Clinical tools (under `/resources`)

- **Peptide Console** (`/resources/peptide-console`) — peptide/bioregulator stacking,
  dosing, and mechanisms, backed by PARACELSUS.
- **ECS Tool** (`/resources/ecs-tool`) and **Ligand Calculator**
  (`/resources/ligand-calculator`) — endocannabinoid pharmacokinetics, safety/risk, and a
  CYP450 interaction map.
- **Dosage Calculator** (`/resources/dosage-calculator`).
- **Blood Microscopy Sample Library** (`/resources/blood-samples`) — reference imagery for
  live-blood comparison and teaching.

---

## 3. The protocol pipeline

```
Member intake  →  DR-FORMULA analysis  →  90-day 5R protocol  →  Google Slides
              →  Drive upload  →  Doctor / Trustee sign-off
```

You submit the intake on **Protocol Assembly**; DR-FORMULA (the Chief Medical Protocol
Agent) produces a complete personalized 90-day protocol using the FF PMA 2026
methodology — root-cause analysis, the 5R phases, peptides, supplement stacks, and daily
schedules. The result lands in the member's dashboard as a presentation for your review.

---

## 4. The agents behind your tools

Allio runs a **47-agent network across 7 divisions**. The ones you'll touch most:

- **DR-FORMULA** — Chief Medical Protocol Agent; generates your 90-day protocols.
- **DR-TRIAGE** and **DR-BAKER** — diagnostics, triage, and clinical oversight/review.
- **PROMETHEUS, HELIX, PARACELSUS** — Science Division research context (genetics,
  peptides, biochemistry) feeding your protocol decisions.
- **Support specialists** — DIANE (nutrition), PETE (peptides), SAM (shipping),
  PAT (products), MAX-MINERAL (minerals), CHIRO (chiropractic), ALLIO-SUPPORT (membership)
  in the Support Hub for your members.

**Which model runs which agent (current lineup):**

- **Anthropic Claude Sonnet 4.5** — clinical and protocol reasoning: DR-FORMULA, DR-TRIAGE,
  PROMETHEUS, HELIX, plus all strategy/legal/engineering agents.
- **Google Gemini** — member-facing support chat (DIANE, PETE, SAM, PAT, MAX-MINERAL,
  ALLIO-SUPPORT, CHIRO), specialty science (RESONANCE, SYNTHESIS, MICROBIA, etc.), and
  Vision-AI blood/skin/X-ray analysis.
- **Research literature APIs** — evidence retrieval: HIPPOCRATES (PubMed),
  PARACELSUS (OpenAlex + PubMed), ORACLE (Semantic Scholar).
- **OpenAI GPT-4o** — workspace and document-signing ops: HERMES (Google Workspace),
  SCRIBE (SignNow); also powers AURORA's narration (TTS) render step.

---

## 5. Saved conversations

Your chats are **persistent**. A doctor-to-Science consult, or any Support thread, is
saved, auto-titled from your first message, and listed in a history sidebar. When you
come back, the agent already has the full thread — context carries across sessions
instead of resetting on every message.

---

## 6. PMA paperwork

When a member's PMA filing or a state addendum is needed, use the standalone **Allio —
PMA Filing Manager** (a separate jump-out app) with your identity pre-loaded. (Note: two
old in-app PMA links were retired; filing now lives in the dedicated Filing Manager.)

---

*Forgotten Formula PMA — "Restoring What Medicine Forgot."*
