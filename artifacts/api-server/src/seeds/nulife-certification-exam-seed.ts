import { db } from "../db";
import { eq, inArray } from "drizzle-orm";
import { quizzes, quizQuestions, quizAnswers } from "@shared/schema";

/**
 * NuLife Sciences track-level FINAL CERTIFICATION EXAMS.
 *
 * The two NuLife tracks (Live Blood Analysis + Dry Blood / OST) already have a
 * per-module graded quiz (4 questions, pass >=80). This seed adds a single
 * comprehensive final exam per track (40 questions drawn 5-per-module across all
 * 8 modules) that brings the NuLife credential to parity with the FFPMA LBA
 * Practitioner certification (which has its own 100-question final exam).
 *
 * Convention (relied on by POST /api/certifications/track/:trackId/complete):
 *   - exam quiz slug = `${trackSlug}-final-exam`
 *   - exam quiz id   = `quiz-${trackSlug}-final-exam`
 * The track-completion endpoint looks the exam up by that slug; if it exists,
 * a passing attempt on it is required (alongside all module quizzes) before the
 * NuLife certificate is issued. Tracks without such an exam are unaffected.
 *
 * Fully idempotent: each exam's questions/answers/quiz are torn down by stable
 * ids and rebuilt on every run.
 */

const PASSING_SCORE = 80;
const MAX_ATTEMPTS = 3;
const TIME_LIMIT_MIN = 60;
const ROLE_ACCESS = ["member", "doctor", "clinic", "admin", "trustee"];

interface ExamAnswerDef {
  text: string;
  isCorrect: boolean;
}

interface ExamQuestionDef {
  id: string;
  text: string;
  explanation: string;
  answers: ExamAnswerDef[];
}

interface TrackExamDef {
  trackSlug: string;
  title: string;
  description: string;
  questions: ExamQuestionDef[];
}

// ---------------------------------------------------------------------------
// NuLife LIVE BLOOD ANALYSIS — final exam (40 questions, 5 per module)
// ---------------------------------------------------------------------------

const liveBloodExamQuestions: ExamQuestionDef[] = [
  // Module 1 — Introduction to Live Blood Analysis
  { id: "nle-01", text: "At what magnification is live blood analysis typically performed?", explanation: "LBA is read at roughly 1000x using oil immersion to resolve cell morphology and motile elements.", answers: [{ text: "~1000x with oil immersion", isCorrect: true }, { text: "40x dry", isCorrect: false }, { text: "100x", isCorrect: false }, { text: "5000x", isCorrect: false }] },
  { id: "nle-02", text: "What kind of sample does LBA examine?", explanation: "LBA observes a single, unstained drop of fresh capillary blood — alive, not a fixed/stained smear.", answers: [{ text: "A single unstained drop of fresh capillary blood", isCorrect: true }, { text: "A fixed and stained blood smear", isCorrect: false }, { text: "Centrifuged plasma", isCorrect: false }, { text: "Clotted venous serum", isCorrect: false }] },
  { id: "nle-03", text: "In the NuLife approach, LBA findings are positioned as:", explanation: "LBA is an educational, terrain-oriented wellness assessment that complements — never replaces — conventional lab testing.", answers: [{ text: "An educational wellness assessment that complements lab testing", isCorrect: true }, { text: "A replacement for conventional lab testing", isCorrect: false }, { text: "A formal medical diagnosis", isCorrect: false }, { text: "A prescription tool", isCorrect: false }] },
  { id: "nle-04", text: "Which microscopy technique makes translucent living cells glow against a black background?", explanation: "Dark field blocks direct light so only light scattered by the specimen reaches the objective.", answers: [{ text: "Dark field microscopy", isCorrect: true }, { text: "Bright field microscopy", isCorrect: false }, { text: "Fluorescent staining", isCorrect: false }, { text: "Electron microscopy", isCorrect: false }] },
  { id: "nle-05", text: "The terrain (milieu) concept holds that:", explanation: "Terrain thinking states the internal environment of blood and tissues governs which cellular and microbial forms appear.", answers: [{ text: "The internal environment governs which forms appear", isCorrect: true }, { text: "Genetics alone determine which forms appear", isCorrect: false }, { text: "Microbes are fixed invaders independent of the host", isCorrect: false }, { text: "Room temperature determines which forms appear", isCorrect: false }] },

  // Module 2 — Red Blood Cell Morphology
  { id: "nle-06", text: "Anisocytosis refers to:", explanation: "Anisocytosis is variation in red blood cell size, a general marker of disturbed production.", answers: [{ text: "Variation in RBC size", isCorrect: true }, { text: "Variation in RBC shape", isCorrect: false }, { text: "Coin-stack aggregation", isCorrect: false }, { text: "Cell fragmentation", isCorrect: false }] },
  { id: "nle-07", text: "Poikilocytosis is the umbrella term for:", explanation: "Poikilocytosis describes abnormal RBC shapes (e.g. ovalocytes, teardrops).", answers: [{ text: "Abnormal RBC shapes", isCorrect: true }, { text: "Abnormal RBC size", isCorrect: false }, { text: "Abnormal RBC colour", isCorrect: false }, { text: "Abnormal RBC count", isCorrect: false }] },
  { id: "nle-08", text: "Microcytes (small RBCs) point toward which terrain stress?", explanation: "Microcytes suggest iron-related or chronic terrain stress, in contrast to macrocytes (B12/folate).", answers: [{ text: "Iron-related / chronic terrain stress", isCorrect: true }, { text: "B12/folate insufficiency", isCorrect: false }, { text: "High zeta potential", isCorrect: false }, { text: "Dehydration only", isCorrect: false }] },
  { id: "nle-09", text: "Target cells (codocytes) are recognised by their:", explanation: "Target cells display a characteristic bull's-eye pattern.", answers: [{ text: "Bull's-eye pattern", isCorrect: true }, { text: "Evenly spiky surface", isCorrect: false }, { text: "Coin-stack arrangement", isCorrect: false }, { text: "Crescent shape", isCorrect: false }] },
  { id: "nle-10", text: "Before naming any RBC abnormality, the analyst must first:", explanation: "Establish that the finding is genuine and not drying artifact — scan promptly and confirm consistency across fields.", answers: [{ text: "Confirm it is genuine and not drying artifact", isCorrect: true }, { text: "Stain the slide for contrast", isCorrect: false }, { text: "Centrifuge the sample", isCorrect: false }, { text: "Raise magnification to 5000x", isCorrect: false }] },

  // Module 3 — Rouleau, Aggregation & Zeta Potential
  { id: "nle-11", text: "How does rouleau differ from irregular aggregation?", explanation: "Rouleau is coin-stack chains that break apart on gentle agitation, whereas pathological aggregation is irregular clumping that tends to persist.", answers: [{ text: "Rouleau is coin-stack chains that re-disperse on agitation", isCorrect: true }, { text: "Rouleau is irregular clumping that persists", isCorrect: false }, { text: "Rouleau is cell fragmentation", isCorrect: false }, { text: "Rouleau is crystal formation", isCorrect: false }] },
  { id: "nle-12", text: "Zeta potential is best described as:", explanation: "Zeta potential is the net negative surface charge that makes RBCs repel one another.", answers: [{ text: "The net negative surface charge that repels RBCs", isCorrect: true }, { text: "The oxygen-carrying capacity of RBCs", isCorrect: false }, { text: "The diameter of an RBC", isCorrect: false }, { text: "The haemoglobin concentration", isCorrect: false }] },
  { id: "nle-13", text: "A falling zeta potential most directly raises which blood property?", explanation: "Loss of repulsive charge lets cells stack/clump, raising whole-blood viscosity and slowing capillary flow.", answers: [{ text: "Whole-blood viscosity", isCorrect: true }, { text: "Oxygen delivery", isCorrect: false }, { text: "Cell diameter", isCorrect: false }, { text: "Zeta repulsion", isCorrect: false }] },
  { id: "nle-14", text: "Which factors reduce zeta potential and promote stacking?", explanation: "Elevated plasma proteins, acidity and toxins lower the surface charge, causing rouleau/aggregation.", answers: [{ text: "Elevated plasma proteins, acidity and toxins", isCorrect: true }, { text: "Good hydration and alkalinity", isCorrect: false }, { text: "Abundant antioxidants", isCorrect: false }, { text: "High oxygen saturation", isCorrect: false }] },
  { id: "nle-15", text: "The red ball test is a qualitative marker of:", explanation: "The red ball test observes cells aggregating into rounded masses as a marker of charge loss and viscosity.", answers: [{ text: "Charge loss and viscosity", isCorrect: true }, { text: "Parasite load", isCorrect: false }, { text: "Fungal cyclogeny stage", isCorrect: false }, { text: "Dried-blood ring number", isCorrect: false }] },

  // Module 4 — White Blood Cells & Immune Assessment
  { id: "nle-16", text: "Eosinophils characteristically rise with which terrain?", explanation: "Eosinophils increase with parasitic and allergic terrain.", answers: [{ text: "Parasitic and allergic terrain", isCorrect: true }, { text: "Bacterial stress", isCorrect: false }, { text: "Dehydration", isCorrect: false }, { text: "Iron deficiency", isCorrect: false }] },
  { id: "nle-17", text: "Active, motile, phagocytic white cells indicate:", explanation: "Vital, phagocytic WBCs engulfing debris indicate a responsive immune terrain.", answers: [{ text: "A responsive immune terrain", isCorrect: true }, { text: "Immune depletion/suppression", isCorrect: false }, { text: "Drying artifact", isCorrect: false }, { text: "Dehydration", isCorrect: false }] },
  { id: "nle-18", text: "Which white cell is the clean-up cell that becomes a tissue macrophage?", explanation: "Monocytes leave the bloodstream and become tissue macrophages.", answers: [{ text: "Monocyte", isCorrect: true }, { text: "Neutrophil", isCorrect: false }, { text: "Eosinophil", isCorrect: false }, { text: "Basophil", isCorrect: false }] },
  { id: "nle-19", text: "The unique value of assessing WBCs in LIVE (vs fixed) blood is:", explanation: "Live samples reveal real-time vitality, motility and phagocytosis that a fixed smear cannot show.", answers: [{ text: "Observing real-time vitality, motility and phagocytosis", isCorrect: true }, { text: "Producing exact automated counts", isCorrect: false }, { text: "Permanent archival staining", isCorrect: false }, { text: "Measuring haemoglobin", isCorrect: false }] },
  { id: "nle-20", text: "Hypersegmented neutrophils are most associated with:", explanation: "Multi-lobed neutrophils link to B12/folate stress and chronic inflammatory burden.", answers: [{ text: "B12/folate stress and chronic inflammation", isCorrect: true }, { text: "Acute dehydration", isCorrect: false }, { text: "High zeta potential", isCorrect: false }, { text: "Normal healthy terrain", isCorrect: false }] },

  // Module 5 — Enderlein's Cyclogeny & Pleomorphism
  { id: "nle-21", text: "Pleomorphism is the theory that microorganisms:", explanation: "Pleomorphism holds that microbial forms change/develop through stages rather than being fixed single species.", answers: [{ text: "Change form and develop through stages", isCorrect: true }, { text: "Are always fixed invading species", isCorrect: false }, { text: "Cannot reproduce in blood", isCorrect: false }, { text: "Are exclusively fungal", isCorrect: false }] },
  { id: "nle-22", text: "The smallest, most primitive form in Enderlein's cyclogeny is the:", explanation: "The protit (with somatids) is the smallest living colloidal particle and the base of the cycle.", answers: [{ text: "Protit", isCorrect: true }, { text: "Fungus", isCorrect: false }, { text: "Thecit", isCorrect: false }, { text: "Ascit", isCorrect: false }] },
  { id: "nle-23", text: "In a balanced terrain, Enderlein's endobiont:", explanation: "The endobiont is a blood symbiont that remains harmless while the terrain stays balanced.", answers: [{ text: "Remains harmless", isCorrect: true }, { text: "Always develops into fungal forms", isCorrect: false }, { text: "Is completely absent", isCorrect: false }, { text: "Destroys red blood cells", isCorrect: false }] },
  { id: "nle-24", text: "The therapeutic direction NuLife emphasises is:", explanation: "Restoring the terrain encourages downward regression of forms toward harmless protits.", answers: [{ text: "Downward regression of forms toward harmless protits", isCorrect: true }, { text: "Upward development toward fungal forms", isCorrect: false }, { text: "Complete sterilisation of the blood", isCorrect: false }, { text: "No change to the terrain", isCorrect: false }] },
  { id: "nle-25", text: "Each NuLife developmental reference sample corresponds to:", explanation: "Recognising a form means placing it on a node of the cyclogeny developmental ladder.", answers: [{ text: "A node on the cyclogeny developmental ladder", isCorrect: true }, { text: "A dried-blood ring number", isCorrect: false }, { text: "An OST layer", isCorrect: false }, { text: "A crystal type", isCorrect: false }] },

  // Module 6 — Blood Parasites & Fungal Forms
  { id: "nle-26", text: "L-forms are best described as:", explanation: "L-forms are cell-wall-deficient bacteria appearing as soft, irregular bodies.", answers: [{ text: "Cell-wall-deficient bacteria", isCorrect: true }, { text: "Enlarged red blood cells", isCorrect: false }, { text: "Crystalline plasma deposits", isCorrect: false }, { text: "Platelet clumps", isCorrect: false }] },
  { id: "nle-27", text: "Fungal forms and pteroharpen indicate the terrain has shifted:", explanation: "These advanced culmination forms mean the terrain has shifted far upward.", answers: [{ text: "Far upward (advanced culmination)", isCorrect: true }, { text: "Toward improved health", isCorrect: false }, { text: "To the most primitive stage", isCorrect: false }, { text: "Not at all", isCorrect: false }] },
  { id: "nle-28", text: "Parasitized RBCs are catalogued in the NuLife library as:", explanation: "The library distinguishes parasitized RBCs as Type I and Type II patterns.", answers: [{ text: "Type I and Type II patterns", isCorrect: true }, { text: "Rings 1 through 7", isCorrect: false }, { text: "Stages A through E", isCorrect: false }, { text: "Layers 1 through 8", isCorrect: false }] },
  { id: "nle-29", text: "A blood finding is most reliably interpreted when it is:", explanation: "Findings are corroborated with associated markers (e.g. an eosinophil rise) rather than relying on a single image.", answers: [{ text: "Corroborated by associated markers", isCorrect: true }, { text: "Read from a single image alone", isCorrect: false }, { text: "Based on magnification alone", isCorrect: false }, { text: "Inferred from plasma colour", isCorrect: false }] },
  { id: "nle-30", text: "Protoplasts, like L-forms, are:", explanation: "Protoplasts are wall-free microbial forms that are easily mistaken for debris.", answers: [{ text: "Wall-free forms easily mistaken for debris", isCorrect: true }, { text: "A type of plasma crystal", isCorrect: false }, { text: "Fungal spores only", isCorrect: false }, { text: "Red cell fragments", isCorrect: false }] },

  // Module 7 — Coagulation, Fibrin & Plaque Assessment
  { id: "nle-31", text: "Fibrin strands, filits and spicules in plasma most directly indicate:", explanation: "They reflect coagulation-cascade activation and an inflammatory or liver-stressed terrain.", answers: [{ text: "Coagulation-cascade activation / inflammation", isCorrect: true }, { text: "Healthy clear plasma", isCorrect: false }, { text: "High zeta potential", isCorrect: false }, { text: "Iron deficiency", isCorrect: false }] },
  { id: "nle-32", text: "NuLife stages blood plaque formations across how many stages?", explanation: "Plaque formations are catalogued across three progressive stages (I-III).", answers: [{ text: "Three (I-III)", isCorrect: true }, { text: "Two", isCorrect: false }, { text: "Five", isCorrect: false }, { text: "Eight", isCorrect: false }] },
  { id: "nle-33", text: "Protein-linkage reading is best interpreted together with:", explanation: "Protein linkage and rouleau severity together gauge how sticky/hypercoagulable the terrain is.", answers: [{ text: "Rouleau / aggregation severity", isCorrect: true }, { text: "The dried-blood ring number", isCorrect: false }, { text: "The eosinophil count", isCorrect: false }, { text: "Cover-slip thickness", isCorrect: false }] },
  { id: "nle-34", text: "A dense fibrin network across the field suggests:", explanation: "Dense fibrin indicates a strongly hypercoagulable, higher-risk circulatory terrain.", answers: [{ text: "A hypercoagulable, higher-risk terrain", isCorrect: true }, { text: "A healthy, low-risk terrain", isCorrect: false }, { text: "Dehydration only", isCorrect: false }, { text: "A normal post-meal change", isCorrect: false }] },
  { id: "nle-35", text: "Healthy fresh plasma is characterised by:", explanation: "Healthy plasma is clear with minimal protein structure.", answers: [{ text: "Being clear with minimal protein structure", isCorrect: true }, { text: "A dense fibrin mesh", isCorrect: false }, { text: "Abundant crystals", isCorrect: false }, { text: "Many fat globules", isCorrect: false }] },

  // Module 8 — Nutritional Markers & Terrain Assessment
  { id: "nle-36", text: "Chylous material (chylomicrons) in plasma chiefly reflects:", explanation: "Chylomicrons are fat globules reflecting recent fat intake or impaired fat digestion; fasting context matters.", answers: [{ text: "Recent fat intake / fat digestion", isCorrect: true }, { text: "Iron deficiency", isCorrect: false }, { text: "Bacterial infection", isCorrect: false }, { text: "High zeta potential", isCorrect: false }] },
  { id: "nle-37", text: "In NuLife terrain analysis, pH represents:", explanation: "pH is the acid-alkaline balance of the terrain.", answers: [{ text: "Acid-alkaline balance", isCorrect: true }, { text: "Oxidative-reductive state", isCorrect: false }, { text: "Mineral/electrolyte load", isCorrect: false }, { text: "Blood pressure", isCorrect: false }] },
  { id: "nle-38", text: "In NuLife terrain analysis, rH2 represents:", explanation: "rH2 is the oxidative-reductive (redox) state of the terrain.", answers: [{ text: "Oxidative-reductive (redox) state", isCorrect: true }, { text: "Acid-alkaline balance", isCorrect: false }, { text: "Mineral/electrolyte load", isCorrect: false }, { text: "Whole-blood viscosity", isCorrect: false }] },
  { id: "nle-39", text: "In NuLife terrain analysis, resistivity reflects:", explanation: "Resistivity reflects the mineral/electrolyte load of the terrain.", answers: [{ text: "Mineral / electrolyte load", isCorrect: true }, { text: "Redox state", isCorrect: false }, { text: "Acid-alkaline balance", isCorrect: false }, { text: "Oxygen saturation", isCorrect: false }] },
  { id: "nle-40", text: "The capstone skill of nutritional/terrain assessment is:", explanation: "Synthesising visual microscopy findings with pH/rH2/resistivity terrain numbers into one wellness narrative.", answers: [{ text: "Synthesising microscopy findings with pH/rH2/resistivity numbers", isCorrect: true }, { text: "Memorising reference ranges", isCorrect: false }, { text: "Operating a centrifuge", isCorrect: false }, { text: "Staining slides", isCorrect: false }] },
];

// ---------------------------------------------------------------------------
// NuLife DRY BLOOD ANALYSIS (OST) — final exam (40 questions, 5 per module)
// ---------------------------------------------------------------------------

const dryBloodExamQuestions: ExamQuestionDef[] = [
  // Module 1 — Introduction to Dry Blood Analysis (OST)
  { id: "nde-01", text: "The OST examines a blood drop that has been:", explanation: "Unlike live blood, the OST reads a drop that has been allowed to clot and dry on a slide.", answers: [{ text: "Allowed to clot and dry on a slide", isCorrect: true }, { text: "Kept alive under oil immersion", isCorrect: false }, { text: "Centrifuged into layers", isCorrect: false }, { text: "Stained with dye", isCorrect: false }] },
  { id: "nde-02", text: "The central indicator read in the OST is:", explanation: "The OST reads lacunae (white gaps) in the fibrin polymerisation as markers of oxidative stress.", answers: [{ text: "Lacunae (white gaps) in the fibrin polymerisation", isCorrect: true }, { text: "Cell motility", isCorrect: false }, { text: "Plasma colour", isCorrect: false }, { text: "White blood cell count", isCorrect: false }] },
  { id: "nde-03", text: "A tight, continuous fibrin mesh with few gaps indicates:", explanation: "Tight continuous polymerisation reflects a low-oxidative-stress sample.", answers: [{ text: "Low oxidative stress", isCorrect: true }, { text: "High oxidative stress", isCorrect: false }, { text: "Active infection", isCorrect: false }, { text: "Dehydration artifact", isCorrect: false }] },
  { id: "nde-04", text: "The standard OST collection builds up how many layers?", explanation: "Successive drops are touched to the same area to build up to eight layers.", answers: [{ text: "Eight", isCorrect: true }, { text: "Two", isCorrect: false }, { text: "Four", isCorrect: false }, { text: "Twelve", isCorrect: false }] },
  { id: "nde-05", text: "Another historical name for the OST is the:", explanation: "OST is also known as the Bradford variable projection or HLB (Heitan-LaGarde-Bradford) test.", answers: [{ text: "HLB / Bradford variable projection test", isCorrect: true }, { text: "Zeta potential test", isCorrect: false }, { text: "Complete blood count", isCorrect: false }, { text: "Red ball test", isCorrect: false }] },

  // Module 2 — The 8-Ring System
  { id: "nde-06", text: "The dried blood drop is mapped as:", explanation: "NuLife maps the dried drop as seven concentric rings plus the centre.", answers: [{ text: "Seven concentric rings plus the centre", isCorrect: true }, { text: "Three rings plus centre", isCorrect: false }, { text: "Ten rings plus centre", isCorrect: false }, { text: "Five rings with no centre", isCorrect: false }] },
  { id: "nde-07", text: "Ring 1 (the outermost ring) corresponds to:", explanation: "Ring 1 maps to skin, head, neck and metals toxicity.", answers: [{ text: "Skin, head, neck and metals toxicity", isCorrect: true }, { text: "Reproductive organs", isCorrect: false }, { text: "Kidneys and liver", isCorrect: false }, { text: "Lungs and breast", isCorrect: false }] },
  { id: "nde-08", text: "Ring 4 corresponds to:", explanation: "Ring 4 maps to lungs, breast and hormones.", answers: [{ text: "Lungs, breast and hormones", isCorrect: true }, { text: "Skin and head", isCorrect: false }, { text: "Reproductive organs", isCorrect: false }, { text: "Lymph nodes and edema", isCorrect: false }] },
  { id: "nde-09", text: "Reproductive organs map to:", explanation: "Reproductive organs map to Ring 7 and the centre of the dried drop.", answers: [{ text: "Ring 7 and the centre", isCorrect: true }, { text: "Ring 1 (outer)", isCorrect: false }, { text: "Ring 2", isCorrect: false }, { text: "The slide edge", isCorrect: false }] },
  { id: "nde-10", text: "To interpret a dried-blood finding, the analyst combines ring location with:", explanation: "Interpretation combines where a disturbance sits (which ring) with what it looks like (gap, dark spot, wave).", answers: [{ text: "Its morphology (gap, dark spot, wave)", isCorrect: true }, { text: "The member's age", isCorrect: false }, { text: "The room temperature", isCorrect: false }, { text: "The slide's serial number", isCorrect: false }] },

  // Module 3 — Layer Analysis (8 Layers)
  { id: "nde-11", text: "The layer system divides the OST assessment by:", explanation: "Where rings divide the drop radially, layers divide the assessment by depth.", answers: [{ text: "Depth", isCorrect: true }, { text: "Colour", isCorrect: false }, { text: "Temperature", isCorrect: false }, { text: "Magnification", isCorrect: false }] },
  { id: "nde-12", text: "Layers 1-2 reflect which conditions?", explanation: "Layers 1-2 reflect external body conditions: skin, lymph, brain and extremities.", answers: [{ text: "External conditions (skin, lymph, brain, extremities)", isCorrect: true }, { text: "Reproductive organs", isCorrect: false }, { text: "Liver and kidneys", isCorrect: false }, { text: "Hormonal organs only", isCorrect: false }] },
  { id: "nde-13", text: "Deep internal organs (kidneys, liver, reproductive) are reflected in which layers?", explanation: "Layers 6-8 reflect the deep internal organs.", answers: [{ text: "Layers 6-8", isCorrect: true }, { text: "Layers 1-2", isCorrect: false }, { text: "Layers 3-5", isCorrect: false }, { text: "Only the centre", isCorrect: false }] },
  { id: "nde-14", text: "A finding persisting through multiple layers suggests:", explanation: "Persistence across layers suggests a more established, systemic terrain pattern.", answers: [{ text: "An established / systemic pattern", isCorrect: true }, { text: "A recent, localised change", isCorrect: false }, { text: "A collection artifact only", isCorrect: false }, { text: "Nothing of significance", isCorrect: false }] },
  { id: "nde-15", text: "Together, the ring and layer systems form:", explanation: "The ring (location) and layer (depth) systems form a two-dimensional map of the dried sample.", answers: [{ text: "A two-dimensional map of location and depth", isCorrect: true }, { text: "A single radial map", isCorrect: false }, { text: "A colour scale", isCorrect: false }, { text: "A collection timeline", isCorrect: false }] },

  // Module 4 — PPP Patterns & Oxidative Stress
  { id: "nde-16", text: "PPP stands for:", explanation: "PPP = polymerised protein puddles, the clear protein-poor pools that interrupt the fibrin net.", answers: [{ text: "Polymerised protein puddles", isCorrect: true }, { text: "Plasma platelet panel", isCorrect: false }, { text: "Peripheral protein profile", isCorrect: false }, { text: "Primary parasite phase", isCorrect: false }] },
  { id: "nde-17", text: "Clear lacunae (white gaps) in the OST are interpreted as markers of:", explanation: "Clear lacunae indicate oxidative stress and free-radical burden.", answers: [{ text: "Oxidative stress / free-radical burden", isCorrect: true }, { text: "Heavy-metal toxicity", isCorrect: false }, { text: "Healthy polymerisation", isCorrect: false }, { text: "Dehydration", isCorrect: false }] },
  { id: "nde-18", text: "Dark spots in the OST most indicate:", explanation: "Dark spots are interpreted as heavy-metal toxicity markers, especially in the outer rings.", answers: [{ text: "Heavy-metal toxicity", isCorrect: true }, { text: "Oxidative stress", isCorrect: false }, { text: "Normal fibrin", isCorrect: false }, { text: "A recent meal", isCorrect: false }] },
  { id: "nde-19", text: "A near-absence of PPPs indicates:", explanation: "Few/absent PPPs indicate well-organised polymerisation and low stress.", answers: [{ text: "Well-organised polymerisation (low stress)", isCorrect: true }, { text: "Severe oxidative stress", isCorrect: false }, { text: "Heavy-metal toxicity", isCorrect: false }, { text: "Collection artifact", isCorrect: false }] },
  { id: "nde-20", text: "Lacunae concentrated in a single ring suggest the oxidative stress relates to:", explanation: "Because the ring system localises findings, ring-specific lacunae point to that ring's body system.", answers: [{ text: "The body system mapped to that ring", isCorrect: true }, { text: "Every body system equally", isCorrect: false }, { text: "Collection artifact", isCorrect: false }, { text: "Blood type", isCorrect: false }] },

  // Module 5 — Organ-Specific Patterns in OST
  { id: "nde-21", text: "Liver and gallbladder markers are localised to which rings?", explanation: "Kidney/liver/spleen/colon/gallbladder map to Rings 5-6 (and deeper layers).", answers: [{ text: "Rings 5-6", isCorrect: true }, { text: "Ring 1", isCorrect: false }, { text: "The centre only", isCorrect: false }, { text: "Ring 3", isCorrect: false }] },
  { id: "nde-22", text: "Why cross-reference liver/gallbladder OST markers with live-blood findings?", explanation: "Liver/gallbladder relate to detoxification and tie to live-blood fibrin/coagulation findings, strengthening interpretation.", answers: [{ text: "Because they corroborate fibrin/detox findings", isCorrect: true }, { text: "To replace the live-blood test", isCorrect: false }, { text: "To measure blood pressure", isCorrect: false }, { text: "There is no reason to", isCorrect: false }] },
  { id: "nde-23", text: "Head and neck involvement is read from:", explanation: "Head and neck involvement is read from the outer ring (Ring 1).", answers: [{ text: "The outer ring (Ring 1)", isCorrect: true }, { text: "The centre", isCorrect: false }, { text: "Ring 5", isCorrect: false }, { text: "Ring 7", isCorrect: false }] },
  { id: "nde-24", text: "Organ-specific attribution combines ring location with:", explanation: "Attribution combines where the disturbance sits (ring) with what it looks like (morphology).", answers: [{ text: "The disturbance's morphology", isCorrect: true }, { text: "The member's age only", isCorrect: false }, { text: "The slide's serial number", isCorrect: false }, { text: "The room temperature", isCorrect: false }] },
  { id: "nde-25", text: "Cardiac and thyroid/adrenal signatures are localised using:", explanation: "These patterns are localised using the circulatory/hormonal rings and layers.", answers: [{ text: "The circulatory / hormonal rings and layers", isCorrect: true }, { text: "Only the centre", isCorrect: false }, { text: "Ring 1 only", isCorrect: false }, { text: "The slide edge", isCorrect: false }] },

  // Module 6 — Toxicity & Degenerative Patterns
  { id: "nde-26", text: "Metals toxicity in dried blood typically presents as:", explanation: "Metals toxicity shows as dark shadows and waves, often at the edges/outer rings.", answers: [{ text: "Dark shadows and waves", isCorrect: true }, { text: "Clear white lacunae", isCorrect: false }, { text: "Coin-stacked cells", isCorrect: false }, { text: "Fat globules", isCorrect: false }] },
  { id: "nde-27", text: "Calcium spoke formations and cracked patterns indicate:", explanation: "These degenerative signatures indicate severe, long-standing oxidative burden.", answers: [{ text: "Severe oxidative / degenerative burden", isCorrect: true }, { text: "A healthy sample", isCorrect: false }, { text: "Recent fat intake", isCorrect: false }, { text: "High zeta potential", isCorrect: false }] },
  { id: "nde-28", text: "A fungal signature in dried blood is most valuable because it:", explanation: "It corroborates advanced cyclogeny/fungal findings from live blood, providing a second line of evidence.", answers: [{ text: "Corroborates advanced live-blood cyclogeny findings", isCorrect: true }, { text: "Replaces the need for live blood", isCorrect: false }, { text: "Measures hydration", isCorrect: false }, { text: "Sets the ring count", isCorrect: false }] },
  { id: "nde-29", text: "Clear lacunae versus dark intrusions differ in that:", explanation: "Clear lacunae indicate oxidative stress while dark intrusions indicate metals toxicity — different meanings.", answers: [{ text: "Clear = oxidative stress; dark = metals toxicity", isCorrect: true }, { text: "They mean the same thing", isCorrect: false }, { text: "Both indicate healthy terrain", isCorrect: false }, { text: "Both are always artifact", isCorrect: false }] },
  { id: "nde-30", text: "Distinguishing clear gaps from dark intrusions matters because:", explanation: "The two carry different meanings and different wellness implications.", answers: [{ text: "They carry different meanings / wellness implications", isCorrect: true }, { text: "They look identical and either label is fine", isCorrect: false }, { text: "Only a cosmetic colour differs", isCorrect: false }, { text: "Neither one matters", isCorrect: false }] },

  // Module 7 — Four Stages of Disease Progression
  { id: "nde-31", text: "How many progressive stages does the OST disease-progression model use?", explanation: "NuLife frames dried-blood findings along four progressive stages.", answers: [{ text: "Four", isCorrect: true }, { text: "Two", isCorrect: false }, { text: "Seven", isCorrect: false }, { text: "Ten", isCorrect: false }] },
  { id: "nde-32", text: "Edge analysis is used to detect:", explanation: "Edge analysis examines the outer margin where early changes often first appear.", answers: [{ text: "Early changes at the outer margin", isCorrect: true }, { text: "Reproductive findings only", isCorrect: false }, { text: "The exact white-cell count", isCorrect: false }, { text: "Blood type", isCorrect: false }] },
  { id: "nde-33", text: "'Lake filling' describes:", explanation: "Lake formations are large coalesced clear areas; 'lake filling' describes whether they are empty or filling in (the direction of change).", answers: [{ text: "Whether large clear areas are empty or filling in", isCorrect: true }, { text: "The colour of the plasma", isCorrect: false }, { text: "The number of rings", isCorrect: false }, { text: "The cover-slip angle", isCorrect: false }] },
  { id: "nde-34", text: "The unifying indicator across all four stages is:", explanation: "Polymerisation integrity — tight and continuous (healthy) versus progressively disrupted (advancing).", answers: [{ text: "Polymerisation integrity", isCorrect: true }, { text: "Plasma colour", isCorrect: false }, { text: "Cell motility", isCorrect: false }, { text: "Slide temperature", isCorrect: false }] },
  { id: "nde-35", text: "Because the OST is stable and repeatable, re-testing allows the analyst to:", explanation: "Re-testing shows whether polymerisation is tightening (improving) or becoming more disrupted (declining).", answers: [{ text: "Track terrain trajectory over time", isCorrect: true }, { text: "Diagnose a specific disease", isCorrect: false }, { text: "Measure exact metal concentrations", isCorrect: false }, { text: "Replace all other assessment", isCorrect: false }] },

  // Module 8 — Clinical Integration: Live + Dry Blood Combined
  { id: "nde-36", text: "The capstone skill of clinical integration is:", explanation: "Synthesising live-blood (behavioural) and dried-blood (localisable) findings into one coherent terrain narrative.", answers: [{ text: "Synthesising live and dried findings", isCorrect: true }, { text: "Memorising reference ranges", isCorrect: false }, { text: "Operating the centrifuge", isCorrect: false }, { text: "Staining slides", isCorrect: false }] },
  { id: "nde-37", text: "Rouleau and dense fibrin (live) coinciding with lacunae and dark waves (dried) tell a consistent story of:", explanation: "Together these findings indicate an oxidative, hypercoagulable terrain.", answers: [{ text: "An oxidative, hypercoagulable terrain", isCorrect: true }, { text: "A healthy terrain", isCorrect: false }, { text: "Dehydration only", isCorrect: false }, { text: "Collection artifact", isCorrect: false }] },
  { id: "nde-38", text: "A complete biological terrain profile combines morphology, ring/layer/stage and:", explanation: "It also incorporates the pH/rH2/resistivity terrain measurements.", answers: [{ text: "pH/rH2/resistivity terrain numbers", isCorrect: true }, { text: "The member's credit score", isCorrect: false }, { text: "Room humidity", isCorrect: false }, { text: "Microscope brand", isCorrect: false }] },
  { id: "nde-39", text: "Within a PMA, blood-analysis findings are appropriately framed as:", explanation: "Findings are shared member-to-member as educational wellness information, never as diagnosis, prescription or treatment.", answers: [{ text: "Educational wellness information", isCorrect: true }, { text: "A formal medical diagnosis", isCorrect: false }, { text: "A prescription for medication", isCorrect: false }, { text: "A guaranteed cure plan", isCorrect: false }] },
  { id: "nde-40", text: "Discrepancies between live and dried findings are:", explanation: "Discrepancies are equally informative and prompt closer review rather than being ignored.", answers: [{ text: "Informative and prompt closer review", isCorrect: true }, { text: "Always errors to ignore", isCorrect: false }, { text: "Proof of artifact every time", isCorrect: false }, { text: "Irrelevant to interpretation", isCorrect: false }] },
];

const trackExams: TrackExamDef[] = [
  {
    trackSlug: "nulife-live-blood-certification",
    title: "NuLife Live Blood Analysis — Final Certification Exam",
    description:
      "Comprehensive 40-question final examination drawn across all 8 modules of the NuLife Live Blood Analysis Certification (introduction, RBC morphology, rouleau/zeta potential, WBC/immune, cyclogeny/pleomorphism, parasites/fungal forms, coagulation/fibrin, and nutritional/terrain assessment). Passing score: 80%. Maximum 3 attempts. Required, alongside all module quizzes, to earn the NuLife Live Blood Analysis certificate.",
    questions: liveBloodExamQuestions,
  },
  {
    trackSlug: "nulife-dry-blood-ost-certification",
    title: "NuLife Dry Blood Analysis (OST) — Final Certification Exam",
    description:
      "Comprehensive 40-question final examination drawn across all 8 modules of the NuLife Dry Blood Analysis (OST) Certification (OST/HLB fundamentals, the 8-ring system, layer analysis, PPP/oxidative-stress patterns, organ-specific patterns, toxicity/degeneration, the four-stage progression model, and clinical integration). Passing score: 80%. Maximum 3 attempts. Required, alongside all module quizzes, to earn the NuLife Dry Blood Analysis certificate.",
    questions: dryBloodExamQuestions,
  },
];

export function nulifeExamQuizId(trackSlug: string): string {
  return `quiz-${trackSlug}-final-exam`;
}

export function nulifeExamQuizSlug(trackSlug: string): string {
  return `${trackSlug}-final-exam`;
}

export async function seedNuLifeCertificationExams(): Promise<{ exams: number; questions: number }> {
  let examsSeeded = 0;
  let questionsSeeded = 0;

  for (const exam of trackExams) {
    const quizId = nulifeExamQuizId(exam.trackSlug);
    const quizSlug = nulifeExamQuizSlug(exam.trackSlug);
    const questionIds = exam.questions.map(q => q.id);

    // Idempotent teardown by stable ids.
    try {
      if (questionIds.length > 0) {
        await db.delete(quizAnswers).where(inArray(quizAnswers.questionId, questionIds));
      }
      await db.delete(quizQuestions).where(eq(quizQuestions.quizId, quizId));
      await db.delete(quizzes).where(eq(quizzes.id, quizId));
    } catch (e: any) {
      console.log(`[NuLife Cert Exam] Cleanup note (${exam.trackSlug}):`, e.message?.substring(0, 100));
    }

    await db.insert(quizzes).values({
      id: quizId,
      title: exam.title,
      slug: quizSlug,
      description: exam.description,
      difficulty: "advanced",
      passingScore: PASSING_SCORE,
      maxAttempts: MAX_ATTEMPTS,
      timeLimit: TIME_LIMIT_MIN,
      questionsCount: exam.questions.length,
      isActive: true,
      requiresMembership: true,
      roleAccess: ROLE_ACCESS,
    });

    for (let qi = 0; qi < exam.questions.length; qi++) {
      const q = exam.questions[qi];
      await db.insert(quizQuestions).values({
        id: q.id,
        quizId,
        questionText: q.text,
        questionType: "multiple_choice",
        explanation: q.explanation,
        sortOrder: qi + 1,
        points: 1,
        isActive: true,
      });

      for (let a = 0; a < q.answers.length; a++) {
        await db.insert(quizAnswers).values({
          questionId: q.id,
          answerText: q.answers[a].text,
          isCorrect: q.answers[a].isCorrect,
          sortOrder: a + 1,
        });
      }
      questionsSeeded++;
    }

    examsSeeded++;
    console.log(`[NuLife Cert Exam] Seeded final exam for ${exam.trackSlug} (${exam.questions.length} questions).`);
  }

  return { exams: examsSeeded, questions: questionsSeeded };
}
