import { db } from "../db";
import {
  trainingModules,
  trainingTracks,
  trackModules,
  trainingModuleSections,
  trainingModuleKeyPoints,
  quizzes,
  quizQuestions,
  quizAnswers,
  moduleQuizzes,
  achievements,
} from "@shared/schema";
import { eq, inArray } from "drizzle-orm";

/**
 * NuLife Sciences Blood Analysis certification tracks (Live Blood Analysis +
 * Dry Blood / OST). This seed is a VERIFY -> GAP-FILL -> INTEGRATE pass:
 *   - Reconciles the two NuLife tracks + their 16 modules against the deck.
 *   - Gap-fills each module with sections, key points and a graded quiz so the
 *     courses are complete (previously the modules were content-less shells).
 *   - Surfaces the tracks cleanly in the College catalog under the shared
 *     "Live Blood Analysis" department and cross-links them with the FFPMA LBA
 *     Practitioner certification so members understand how the two relate.
 *   - Issues completion certificates via per-track achievement badges.
 *
 * Source attribution: every module/track credits "NuLife Sciences" and its
 * findings map to the NuLife blood-sample reference library (see
 * nulife-blood-samples-seed.ts) which grounds the AI blood analyzer.
 *
 * Fully idempotent: modules/tracks are matched by their unique slug (so the
 * function works whether ids are pre-existing uuids or freshly generated), and
 * all child content (sections, key points, quizzes, links, achievements) is
 * torn down and rebuilt by stable slug-derived ids on every run.
 */

const NULIFE_DEPARTMENT = "Live Blood Analysis";
const NULIFE_INSTRUCTOR = "NuLife Sciences";
const NULIFE_INSTRUCTOR_TITLE = "Blood Analysis Tutorial Program";
const FFPMA_LBA_TRACK_SLUG = "track-lba-practitioner";
const CROSSLINK_MARKER = "[Companion track]";
const PASSING_SCORE = 80;

// Representative imagery extracted from the NuLife Sciences Blood Analysis
// Tutorial deck (the Google Drive source folder), staged under the ffpma
// artifact's public assets so it serves at `/assets/nulife/<file>`. `hero` is
// the module banner image; `sections` align by section index (null = that
// section has no plate). These are the deck's dark-field microscopy photos,
// 8-ring / 8-layer diagrams and OST pattern plates referenced in each module.
const NULIFE_IMG_BASE = "/assets/nulife/";

const NULIFE_MODULE_IMAGES: Record<
  string,
  { hero?: string; sections?: (string | null)[] }
> = {
  "nulife-lba-introduction": {
    hero: "live-blood-drop.jpg",
    sections: ["live-blood-field.jpg", "sample-collection.jpg", "healthy-rbc.jpg"],
  },
  "nulife-rbc-morphology": {
    hero: "healthy-rbc.jpg",
    sections: ["healthy-rbc-detail.jpg", "live-blood-field.jpg", null],
  },
  "nulife-rouleau-aggregation": {
    hero: "aggregation-field.jpg",
    sections: ["aggregation-tight.jpg", null, null],
  },
  "nulife-wbc-immune": { hero: "live-blood-field.jpg" },
  "nulife-cyclogeny-pleomorphism": {
    hero: "fungal-forms.jpg",
    sections: ["fungal-forms.jpg", "four-stages.jpg", null],
  },
  "nulife-parasites-fungal": {
    hero: "parasites.jpg",
    sections: ["parasite-detail.jpg", "fungal-forms.jpg", null],
  },
  "nulife-coagulation-fibrin": {
    hero: "fibrin-spicules.jpg",
    sections: ["fibrin-spicules.jpg", null, null],
  },
  "nulife-nutritional-terrain": {
    hero: "crystals.jpg",
    sections: [null, "heavy-metals.jpg", null],
  },
  "nulife-ost-introduction": {
    hero: "dry-blood-sample.jpg",
    sections: ["dry-blood-sample.jpg", null, "dry-blood-cracked.jpg"],
  },
  "nulife-ost-ring-system": {
    hero: "ring-system.jpg",
    sections: ["ring-explanation.jpg", "ring-system.jpg", "ring-1.jpg"],
  },
  "nulife-ost-layers": {
    hero: "eight-layers.jpg",
    sections: ["eight-layers.jpg", null, null],
  },
  "nulife-ost-ppp-patterns": {
    hero: "ppp-coastline.jpg",
    sections: ["ppp-coastline.jpg", "lacunae-lakes.jpg", "heavy-metals.jpg"],
  },
  "nulife-ost-organ-patterns": {
    hero: "organ-cardiac.jpg",
    sections: ["organ-cardiac.jpg", null, null],
  },
  "nulife-ost-toxicity-degeneration": {
    hero: "heavy-metals.jpg",
    sections: ["heavy-metals.jpg", "degenerative-stress.jpg", null],
  },
  "nulife-ost-disease-stages": {
    hero: "four-stages.jpg",
    sections: ["four-stages.jpg", "disease-progression.jpg", null],
  },
  "nulife-ost-clinical-integration": {
    hero: "systemic-integration.jpg",
    sections: ["systemic-integration.jpg", null, null],
  },
};

function nulifeImg(file?: string | null): string | null {
  return file ? NULIFE_IMG_BASE + file : null;
}

interface QuizAnswerDef {
  text: string;
  isCorrect: boolean;
}

interface QuizQuestionDef {
  text: string;
  explanation: string;
  answers: QuizAnswerDef[];
}

interface ModuleSectionDef {
  title: string;
  content: string;
}

interface NuLifeModuleData {
  title: string;
  slug: string;
  description: string;
  category: string;
  sortOrder: number;
  duration: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  sections: ModuleSectionDef[];
  keyPoints: string[];
  quiz: {
    title: string;
    description: string;
    questions: QuizQuestionDef[];
  };
}

interface NuLifeTrackData {
  title: string;
  slug: string;
  description: string;
  estimatedDuration: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  modules: NuLifeModuleData[];
}

// ---------------------------------------------------------------------------
// LIVE BLOOD ANALYSIS MODULES
// ---------------------------------------------------------------------------

const nulifeLiveBloodModules: NuLifeModuleData[] = [
  {
    title: "Introduction to Live Blood Analysis (LBA)",
    slug: "nulife-lba-introduction",
    description:
      "Foundations of live blood analysis using dark field microscopy. Learn the history, equipment setup, sample preparation, and basic principles of evaluating living blood under the microscope. Covers the biological terrain concept and Enderlein's foundational work.",
    category: "live_blood_analysis",
    sortOrder: 100,
    duration: "45 min",
    difficulty: "beginner",
    sections: [
      {
        title: "What Live Blood Analysis Is",
        content:
          "Live blood analysis (LBA) is the observation of a single, unstained drop of fresh capillary blood under a dark field or phase-contrast microscope, typically at 1000x. Because the sample is alive, the analyst observes erythrocyte behaviour, plasma quality and motile elements in real time rather than the fixed, stained smear of conventional hematology. In the NuLife Sciences approach, LBA is an educational, terrain-oriented wellness assessment: it reveals patterns of oxidative stress, digestion, hydration and circulation that complement — but never replace — conventional laboratory testing. The viewing window is short (roughly 15-20 minutes) before the cells begin to dry and artifact appears, so systematic, time-efficient observation is essential.",
      },
      {
        title: "Equipment & Sample Preparation",
        content:
          "A dark field condenser blocks direct light so that only light scattered by the specimen reaches the objective, making translucent living cells glow brightly against a black background. Minimum requirements are a 1000x oil-immersion capability, a quality dark field condenser and a camera for documentation. Sample preparation: cleanse the fingertip, perform a shallow lance, discard the first drop, and touch a clean slide to a fresh drop without squeezing (squeezing introduces tissue fluid and artifact). Apply the cover slip gently to avoid air bubbles, then scan promptly. Cleanliness and calibration of Kohler-style illumination directly determine image quality.",
      },
      {
        title: "Biological Terrain & Enderlein's Foundation",
        content:
          "NuLife's framework rests on the terrain (milieu) concept: the internal environment of the blood and tissues governs which microbial and cellular forms appear. This builds on Antoine Bechamp's pleomorphism and Gunther Enderlein's cyclogeny — the idea that microorganisms develop through stages driven by the condition of the terrain rather than acting as fixed invaders. The analyst's job is to read the terrain: clean free-flowing cells in clear plasma indicate a healthy milieu, while aggregation, debris and developmental microbial forms indicate terrain stress. This foundation is revisited in depth in the Cyclogeny module.",
      },
    ],
    keyPoints: [
      "LBA observes living, unstained capillary blood under dark field/phase contrast at ~1000x.",
      "The viewing window is ~15-20 minutes before drying artifact appears.",
      "Discard the first drop and never squeeze the finger — both introduce artifact.",
      "Dark field makes translucent living cells glow against a black background.",
      "NuLife LBA is an educational terrain assessment that complements, not replaces, lab testing.",
    ],
    quiz: {
      title: "Introduction to LBA — Knowledge Check",
      description: "Verify your understanding of LBA foundations, equipment and the terrain concept.",
      questions: [
        {
          text: "Why is the live blood viewing window limited to roughly 15-20 minutes?",
          explanation:
            "As the unstained living sample sits, the cells dehydrate and degrade, producing artifact (such as crenation) that can be mistaken for genuine findings.",
          answers: [
            { text: "The microscope lamp overheats the slide", isCorrect: false },
            { text: "The sample dries and degrades, producing artifact", isCorrect: true },
            { text: "The stain fades after 20 minutes", isCorrect: false },
            { text: "Oil immersion dissolves the cover slip", isCorrect: false },
          ],
        },
        {
          text: "What does a dark field condenser do?",
          explanation:
            "It blocks direct transmitted light so only light scattered by the specimen reaches the objective, making translucent cells glow against a black background.",
          answers: [
            { text: "Stains the cells blue for contrast", isCorrect: false },
            { text: "Blocks direct light so only scattered light is seen", isCorrect: true },
            { text: "Magnifies the image to 5000x", isCorrect: false },
            { text: "Freezes cell motion for measurement", isCorrect: false },
          ],
        },
        {
          text: "Which sample-collection step prevents tissue-fluid artifact?",
          explanation:
            "Squeezing the finger forces interstitial tissue fluid into the drop; discarding the first drop and using gentle, free-flowing blood avoids this contamination.",
          answers: [
            { text: "Warming the slide before use", isCorrect: false },
            { text: "Squeezing firmly to get a large drop", isCorrect: false },
            { text: "Discarding the first drop and not squeezing", isCorrect: true },
            { text: "Adding saline to the drop", isCorrect: false },
          ],
        },
        {
          text: "The NuLife terrain concept is most directly built on which idea?",
          explanation:
            "Terrain thinking derives from Bechamp's pleomorphism and Enderlein's cyclogeny — microbial forms develop according to the condition of the internal environment.",
          answers: [
            { text: "Pasteur's fixed-germ monomorphism", isCorrect: false },
            { text: "Bechamp/Enderlein pleomorphism and cyclogeny", isCorrect: true },
            { text: "The complete blood count reference ranges", isCorrect: false },
            { text: "Mendelian genetics", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "Red Blood Cell Morphology",
    slug: "nulife-rbc-morphology",
    description:
      "Comprehensive study of red blood cell abnormalities visible under dark field microscopy. Covers anisocytosis, macrocytes, microcytes, poikilocytes, target cells, ovalocytes, echinocytes, acanthocytes, schistocytes, and helmet cells. Learn to identify each morphology and understand its clinical significance.",
    category: "live_blood_analysis",
    sortOrder: 101,
    duration: "60 min",
    difficulty: "intermediate",
    sections: [
      {
        title: "Healthy Erythrocyte Baseline",
        content:
          "A healthy red blood cell is a smooth, round biconcave disc about 7-8 micrometres across with a pale centre, moving freely and separate from its neighbours. Uniformity of size and shape is the baseline against which all abnormalities are judged. Before naming any abnormality, establish that what you see is genuine and not drying artifact: scan promptly, compare central and peripheral fields, and confirm the finding appears consistently across the slide.",
      },
      {
        title: "Size & Shape Variations",
        content:
          "Anisocytosis is variation in RBC size and is a general marker of disturbed production. Macrocytes (enlarged cells) are classically associated with B12/folate insufficiency, while microcytes (small cells) point toward iron-related or chronic terrain stress. Poikilocytosis is the umbrella term for abnormal shapes; ovalocytes (elliptocytes) are oval rather than round. These size/shape variants are read together as a picture of nutritional and metabolic terrain rather than as isolated single findings.",
      },
      {
        title: "Membrane & Fragmentation Abnormalities",
        content:
          "Echinocytes (crenated cells) show evenly spaced surface spicules linked to oxidative stress, fatty-acid imbalance or sometimes drying artifact — distinguishing the two is a core skill. Acanthocytes (spur cells) have irregular, unevenly placed projections associated with lipid-membrane disturbance and liver stress. Target cells (codocytes) display a bull's-eye pattern. Schistocytes are fragmented cells and helmet cells are partially fragmented, both indicating mechanical or oxidative damage. Each maps to a NuLife reference sample so findings can be matched consistently and fed to the AI analyzer.",
      },
    ],
    keyPoints: [
      "Healthy RBCs are smooth biconcave discs ~7-8 microns, free-flowing and uniform.",
      "Anisocytosis (size variation) and poikilocytosis (shape variation) are umbrella markers.",
      "Macrocytes suggest B12/folate stress; microcytes suggest iron/chronic terrain stress.",
      "Echinocytes (even spicules) must be distinguished from drying artifact.",
      "Acanthocytes (uneven spurs), target cells, schistocytes and helmet cells map to specific terrain findings.",
    ],
    quiz: {
      title: "RBC Morphology — Knowledge Check",
      description: "Confirm you can identify and interpret red blood cell morphologies.",
      questions: [
        {
          text: "What is the approximate diameter of a healthy red blood cell?",
          explanation: "Normal erythrocytes are biconcave discs roughly 7-8 micrometres in diameter.",
          answers: [
            { text: "2-3 microns", isCorrect: false },
            { text: "7-8 microns", isCorrect: true },
            { text: "15-20 microns", isCorrect: false },
            { text: "0.5-1 micron", isCorrect: false },
          ],
        },
        {
          text: "Echinocytes are most easily confused with which artifact?",
          explanation:
            "Evenly crenated cells appear as the sample dries, so genuine echinocytosis must be distinguished from drying artifact by scanning promptly and checking consistency.",
          answers: [
            { text: "Rouleaux stacking", isCorrect: false },
            { text: "Drying/crenation artifact", isCorrect: true },
            { text: "Air bubbles", isCorrect: false },
            { text: "Oil droplets", isCorrect: false },
          ],
        },
        {
          text: "How do acanthocytes differ from echinocytes?",
          explanation:
            "Acanthocytes have irregular, unevenly distributed spurs (linked to lipid/liver stress) whereas echinocytes have evenly spaced spicules.",
          answers: [
            { text: "Acanthocytes are larger and rounder", isCorrect: false },
            { text: "Acanthocytes have irregular, unevenly placed projections", isCorrect: true },
            { text: "Acanthocytes are stacked like coins", isCorrect: false },
            { text: "Acanthocytes have no projections", isCorrect: false },
          ],
        },
        {
          text: "Macrocytosis (enlarged RBCs) is classically associated with which terrain stress?",
          explanation: "Enlarged macrocytes are classically linked to B12/folate insufficiency.",
          answers: [
            { text: "Iron deficiency only", isCorrect: false },
            { text: "B12/folate insufficiency", isCorrect: true },
            { text: "Dehydration", isCorrect: false },
            { text: "High platelet count", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "Rouleau, Aggregation & Zeta Potential",
    slug: "nulife-rouleau-aggregation",
    description:
      "Deep dive into rouleau formation, erythrocyte aggregation, and the science of zeta potential. Understand why RBCs stack and clump, how to assess hyperviscosity, and what Mucokehl remediation testing reveals. Includes the red ball test methodology and protein linkage assessment.",
    category: "live_blood_analysis",
    sortOrder: 102,
    duration: "45 min",
    difficulty: "intermediate",
    sections: [
      {
        title: "Rouleau vs Aggregation",
        content:
          "Rouleau is the stacking of red cells like rolls of coins; aggregation is irregular clumping. Both reflect reduced separation between cells. Rouleau is associated with elevated plasma proteins, inflammation, poor protein digestion and dehydration, and signals impaired microcirculation and oxygen delivery. The analyst grades severity (mild chains versus dense networks) and notes whether cells separate when gently agitated — true rouleau breaks apart, while pathological aggregation tends to persist.",
      },
      {
        title: "Zeta Potential & Hyperviscosity",
        content:
          "Healthy erythrocytes carry a net negative surface charge that makes them repel one another; this electrokinetic repulsion is the zeta potential. When plasma proteins, acidity or toxins reduce that charge, repulsion falls and cells stack or clump, raising whole-blood viscosity. So rouleau and aggregation are visible read-outs of a falling zeta potential. Hyperviscosity slows capillary flow and reduces tissue oxygenation, which the analyst correlates with the member's hydration, protein digestion and inflammatory terrain.",
      },
      {
        title: "Red Ball Test & Remediation Observation",
        content:
          "The red ball test observes how cells aggregate into rounded masses as a qualitative marker of charge loss and viscosity. NuLife also describes remediation observation (e.g. Mucokehl-type) in which a charge-restoring agent is introduced and the analyst watches whether stacked cells re-disperse — a return toward free-flowing single cells indicates the aggregation was charge-mediated and reversible. Protein-linkage patterns in the plasma are read alongside to gauge how much of the aggregation is protein-driven.",
      },
    ],
    keyPoints: [
      "Rouleau = coin-stack RBCs; aggregation = irregular clumping; both reduce flow.",
      "Zeta potential is the negative surface charge that keeps RBCs apart.",
      "Falling zeta potential (proteins, acidity, toxins) causes stacking and hyperviscosity.",
      "Grade severity and test whether cells re-disperse on agitation/remediation.",
      "The red ball test and protein-linkage reading qualify charge loss and viscosity.",
    ],
    quiz: {
      title: "Rouleau & Zeta Potential — Knowledge Check",
      description: "Verify your grasp of aggregation, zeta potential and viscosity assessment.",
      questions: [
        {
          text: "Zeta potential refers to what property of red blood cells?",
          explanation:
            "Zeta potential is the net negative surface charge that produces electrokinetic repulsion, keeping cells separated.",
          answers: [
            { text: "Their oxygen-carrying capacity", isCorrect: false },
            { text: "Their net negative surface charge / repulsion", isCorrect: true },
            { text: "Their diameter in microns", isCorrect: false },
            { text: "Their haemoglobin colour", isCorrect: false },
          ],
        },
        {
          text: "Rouleau formation appears as:",
          explanation: "Rouleau is the stacking of red cells resembling rolls or stacks of coins.",
          answers: [
            { text: "Bull's-eye patterned cells", isCorrect: false },
            { text: "Red cells stacked like coins", isCorrect: true },
            { text: "Fragmented cell pieces", isCorrect: false },
            { text: "Spiky crenated cells", isCorrect: false },
          ],
        },
        {
          text: "A falling zeta potential most directly leads to:",
          explanation:
            "Loss of repulsive charge lets cells stack/clump, raising whole-blood viscosity and slowing capillary flow.",
          answers: [
            { text: "Increased zeta repulsion", isCorrect: false },
            { text: "Aggregation and increased viscosity", isCorrect: true },
            { text: "Larger cell diameter", isCorrect: false },
            { text: "Faster capillary flow", isCorrect: false },
          ],
        },
        {
          text: "What does remediation observation (e.g. Mucokehl-type) help determine?",
          explanation:
            "If stacked cells re-disperse when a charge-restoring agent is introduced, the aggregation was charge-mediated and reversible.",
          answers: [
            { text: "The exact platelet count", isCorrect: false },
            { text: "Whether aggregation is charge-mediated and reversible", isCorrect: true },
            { text: "The member's blood type", isCorrect: false },
            { text: "The white cell differential", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "White Blood Cells & Immune Assessment",
    slug: "nulife-wbc-immune",
    description:
      "Identification and clinical assessment of white blood cells in dark field. Covers B-T lymphocytes, basophils, eosinophils, hypersegmented neutrophils, and immune response patterns. Learn to evaluate immune competence through WBC morphology and behavior.",
    category: "live_blood_analysis",
    sortOrder: 103,
    duration: "45 min",
    difficulty: "intermediate",
    sections: [
      {
        title: "White Cell Types in Dark Field",
        content:
          "White cells are larger and far less numerous than red cells, and in dark field they often show internal granularity and, in living samples, motion. Neutrophils are first-responders to bacterial stress; lymphocytes (B and T) drive adaptive immunity; monocytes are the clean-up cells; eosinophils rise with parasitic and allergic terrain; basophils are rare and tied to histamine activity. The analyst estimates relative proportions and, crucially, behaviour rather than producing a precise count.",
      },
      {
        title: "Immune Competence Assessment",
        content:
          "Living white cells reveal vitality: active, motile, phagocytic cells engulfing debris indicate a responsive immune terrain, whereas sluggish or static cells suggest depletion or suppression. The analyst watches for cells actively pursuing microbial or debris targets, notes granulation quality, and observes how quickly cells respond within the viewing window. These behavioural cues are the unique value of LBA over a fixed smear.",
      },
      {
        title: "Reactive & Pathological Patterns",
        content:
          "Hypersegmented neutrophils (nuclei with many lobes) are linked to B12/folate stress and prolonged inflammatory burden. A relative rise in eosinophils points toward parasitic or allergic terrain, supporting findings from the Parasites module. Increased lymphocyte activity may accompany viral terrain. As always, patterns are read together — a single reactive cell is noted, but it is the consistent population pattern that informs the wellness picture.",
      },
    ],
    keyPoints: [
      "WBCs are larger and rarer than RBCs and may show motion in living samples.",
      "Neutrophils (bacterial), lymphocytes (adaptive), monocytes (clean-up), eosinophils (parasite/allergy), basophils (histamine).",
      "LBA assesses WBC behaviour/vitality, not a precise count.",
      "Active phagocytosis indicates a responsive immune terrain; static cells suggest depletion.",
      "Hypersegmented neutrophils link to B12/folate and chronic inflammatory burden.",
    ],
    quiz: {
      title: "WBC & Immune Assessment — Knowledge Check",
      description: "Confirm your understanding of white cell identification and immune-terrain reading.",
      questions: [
        {
          text: "Which white cell is the primary first-responder to bacterial stress?",
          explanation: "Neutrophils are the first-responders that target bacterial threats.",
          answers: [
            { text: "Lymphocytes", isCorrect: false },
            { text: "Neutrophils", isCorrect: true },
            { text: "Basophils", isCorrect: false },
            { text: "Eosinophils", isCorrect: false },
          ],
        },
        {
          text: "A relative rise in eosinophils most supports which terrain?",
          explanation: "Eosinophils increase with parasitic and allergic terrain.",
          answers: [
            { text: "Parasitic/allergic terrain", isCorrect: true },
            { text: "Iron deficiency", isCorrect: false },
            { text: "Dehydration", isCorrect: false },
            { text: "High zeta potential", isCorrect: false },
          ],
        },
        {
          text: "What is the unique advantage of assessing WBCs in LIVE blood?",
          explanation:
            "Living samples reveal vitality and behaviour (motility, phagocytosis) that a fixed, stained smear cannot show.",
          answers: [
            { text: "Exact automated counts", isCorrect: false },
            { text: "Observing cell vitality, motility and phagocytosis", isCorrect: true },
            { text: "Permanent archival staining", isCorrect: false },
            { text: "Measuring haemoglobin", isCorrect: false },
          ],
        },
        {
          text: "Hypersegmented neutrophils are most associated with:",
          explanation: "Multi-lobed (hypersegmented) neutrophils link to B12/folate stress and chronic inflammation.",
          answers: [
            { text: "B12/folate stress and chronic inflammation", isCorrect: true },
            { text: "Acute dehydration", isCorrect: false },
            { text: "High platelet aggregation", isCorrect: false },
            { text: "Normal healthy terrain", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "Enderlein's Cyclogeny & Pleomorphism",
    slug: "nulife-cyclogeny-pleomorphism",
    description:
      "Master Enderlein's cyclogeny — the upward developmental cycle from protits through spermatids, chondrits, symprotits, bacterial forms, thecits, mychits, colloid thecits, dioekothecits, ascits, synascits, and systatogeny to fungal culmination. Understand how terrain drives microbial development.",
    category: "live_blood_analysis",
    sortOrder: 104,
    duration: "90 min",
    difficulty: "advanced",
    sections: [
      {
        title: "Pleomorphism & the Endobiont",
        content:
          "Pleomorphism is the theory that microorganisms can change form, advancing through developmental stages rather than existing as a single fixed species. Enderlein proposed that everyone carries an endobiont — a microbial symbiont living in the blood that remains harmless in a balanced terrain. When the terrain degrades (acidity, toxicity, poor nutrition), the endobiont develops upward into higher, more pathological forms. This is the conceptual heart of NuLife LBA and the lens through which the developmental samples are read.",
      },
      {
        title: "The Upward Developmental Cycle",
        content:
          "Cyclogeny describes the staged ascent of forms: the smallest protits and somatids, through spermatid-like bodies, chondrits, symprotit phase, then organised bacterial forms (thecits/bacterial spheres), mychits, colloid thecits, dioekothecits, ascits (a pathological bacterial phase), synascits and systatogeny, culminating in fungal structures. Each NuLife reference sample corresponds to a node on this cycle, so recognising a form means placing it on the developmental ladder and inferring how far the terrain has shifted.",
      },
      {
        title: "Terrain as the Driver",
        content:
          "The central NuLife teaching is that terrain — not invasion — drives development. Restore the milieu (alkalising, detoxifying, nourishing) and forms are understood to regress downward toward harmless protits; let it degrade and they advance toward fungal culmination. The analyst therefore reports not just which forms are present but the direction of travel, which informs the member's wellness strategy. This cycle directly connects to the Parasites & Fungal Forms module, where the highest stages are examined.",
      },
    ],
    keyPoints: [
      "Pleomorphism: microbial forms change/develop rather than being fixed species.",
      "Enderlein's endobiont is a blood symbiont that stays harmless in balanced terrain.",
      "Cyclogeny is the upward cycle from protits/somatids to fungal culmination.",
      "Each developmental NuLife sample is a node on the cyclogeny ladder.",
      "Terrain drives the direction of development — restore it and forms regress.",
    ],
    quiz: {
      title: "Cyclogeny & Pleomorphism — Knowledge Check",
      description: "Test your mastery of Enderlein's developmental cycle and terrain theory.",
      questions: [
        {
          text: "In Enderlein's model, the endobiont is:",
          explanation:
            "The endobiont is a microbial symbiont carried in the blood that remains harmless while the terrain stays balanced.",
          answers: [
            { text: "An external invading pathogen", isCorrect: false },
            { text: "A blood symbiont harmless in balanced terrain", isCorrect: true },
            { text: "A type of red blood cell", isCorrect: false },
            { text: "A clotting protein", isCorrect: false },
          ],
        },
        {
          text: "Cyclogeny describes:",
          explanation:
            "Cyclogeny is the staged, upward developmental cycle of microbial forms from primitive protits toward fungal culmination.",
          answers: [
            { text: "The clotting cascade", isCorrect: false },
            { text: "The staged upward development of microbial forms", isCorrect: true },
            { text: "Red cell production in marrow", isCorrect: false },
            { text: "The oxygen dissociation curve", isCorrect: false },
          ],
        },
        {
          text: "According to NuLife teaching, what primarily drives forms up the cycle?",
          explanation: "Degradation of the terrain (acidity, toxicity, poor nutrition) drives upward development.",
          answers: [
            { text: "Degradation of the biological terrain", isCorrect: true },
            { text: "Cold storage of the slide", isCorrect: false },
            { text: "High magnification", isCorrect: false },
            { text: "Adding stain", isCorrect: false },
          ],
        },
        {
          text: "The culmination (highest stage) of the cyclogeny cycle is:",
          explanation: "The cycle culminates in fungal structures.",
          answers: [
            { text: "Protits/somatids", isCorrect: false },
            { text: "Fungal forms", isCorrect: true },
            { text: "Healthy erythrocytes", isCorrect: false },
            { text: "Platelets", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "Blood Parasites & Fungal Forms",
    slug: "nulife-parasites-fungal",
    description:
      "Identification of blood parasites, parasitized RBCs, fungal forms, pteroharpen, and L-forms in dark field microscopy. Covers both conventional parasitology and Enderlein's view of parasitic progression in the blood. Includes protoplasts and cell-wall-deficient bacteria.",
    category: "live_blood_analysis",
    sortOrder: 105,
    duration: "60 min",
    difficulty: "advanced",
    sections: [
      {
        title: "Blood Parasites & Parasitized RBCs",
        content:
          "This module covers both the conventional view of blood parasites and Enderlein's developmental view. Parasitized red cells are observed as Type I and Type II patterns in the NuLife library, where inclusions or altered cell appearance indicate parasitic involvement. The analyst documents the form, its frequency and any associated eosinophil rise from the WBC module, building a corroborated picture rather than relying on a single image.",
      },
      {
        title: "Fungal Forms, Pteroharpen & Advanced Cyclogeny",
        content:
          "At the top of the cyclogeny ladder are fungal forms — the culmination phase associated with the most degraded terrain. Pteroharpen are distinctive advanced structures described by Enderlein, and 'Fungus (Advanced Cyclogeny Culmination)' in the NuLife library marks the end-stage. Recognising these forms tells the analyst the terrain has shifted far upward, and the wellness emphasis becomes terrain restoration to encourage regression of these forms.",
      },
      {
        title: "L-Forms & Protoplasts",
        content:
          "L-forms are cell-wall-deficient bacteria that appear as soft, irregular bodies because they lack a rigid wall; protoplasts are similarly wall-free forms. They are easy to overlook and easy to confuse with debris, so they are studied as distinct NuLife reference samples. Their presence supports an interpretation of bacterial-phase terrain stress and ties back to the bacterial nodes (thecits, ascits) of the cyclogeny module.",
      },
    ],
    keyPoints: [
      "Covers both conventional parasitology and Enderlein's developmental view.",
      "Parasitized RBCs appear as Type I and Type II patterns in the NuLife library.",
      "Fungal forms and pteroharpen mark the advanced culmination of cyclogeny.",
      "L-forms are cell-wall-deficient bacteria — soft, irregular, easily mistaken for debris.",
      "Findings are corroborated with eosinophil patterns and other terrain markers.",
    ],
    quiz: {
      title: "Parasites & Fungal Forms — Knowledge Check",
      description: "Verify recognition of parasitic, fungal and cell-wall-deficient forms.",
      questions: [
        {
          text: "L-forms are best described as:",
          explanation: "L-forms are cell-wall-deficient bacteria, appearing as soft irregular bodies lacking a rigid wall.",
          answers: [
            { text: "Cell-wall-deficient bacteria", isCorrect: true },
            { text: "Large red blood cells", isCorrect: false },
            { text: "Crystalline plasma deposits", isCorrect: false },
            { text: "Platelet clumps", isCorrect: false },
          ],
        },
        {
          text: "In cyclogeny terms, fungal forms represent:",
          explanation: "Fungal forms are the culmination/end-stage of the upward developmental cycle.",
          answers: [
            { text: "The earliest primitive stage", isCorrect: false },
            { text: "The advanced culmination stage", isCorrect: true },
            { text: "A normal healthy finding", isCorrect: false },
            { text: "A type of white cell", isCorrect: false },
          ],
        },
        {
          text: "Parasitized RBCs are catalogued in the NuLife library as:",
          explanation: "The library distinguishes parasitized RBCs as Type I and Type II patterns.",
          answers: [
            { text: "A single undifferentiated finding", isCorrect: false },
            { text: "Type I and Type II patterns", isCorrect: true },
            { text: "Stages A through E", isCorrect: false },
            { text: "Rings 1 through 7", isCorrect: false },
          ],
        },
        {
          text: "Why are L-forms easy to miss?",
          explanation:
            "Lacking a rigid wall, they appear soft and irregular and can be mistaken for debris, so they are studied as a distinct reference form.",
          answers: [
            { text: "They are brightly stained", isCorrect: false },
            { text: "They are soft/irregular and resemble debris", isCorrect: true },
            { text: "They are larger than white cells", isCorrect: false },
            { text: "They only appear in dried blood", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "Coagulation, Fibrin & Plaque Assessment",
    slug: "nulife-coagulation-fibrin",
    description:
      "Assessment of fibrin strands, filits, spicules, protein linkage patterns, and blood plaque formations (Stages I-III). Learn to evaluate coagulation cascade activation, hypercoagulability, and cardiovascular risk through dark field observation of blood protein patterns.",
    category: "live_blood_analysis",
    sortOrder: 106,
    duration: "45 min",
    difficulty: "intermediate",
    sections: [
      {
        title: "Fibrin, Filits & Spicules",
        content:
          "Fresh healthy plasma is clear with minimal protein structure. Fibrin strands, filits and spicules are protein threads and needle-like projections in the plasma that indicate activation of the coagulation cascade and an inflammatory or liver-stressed terrain. The analyst notes the density and length of these structures — occasional fine strands differ markedly from dense fibrin networks that suggest a strongly hypercoagulable picture.",
      },
      {
        title: "Protein Linkage & Hypercoagulability",
        content:
          "Protein-linkage patterns describe how plasma proteins bridge between cells and structures, contributing both to aggregation (from the Rouleau module) and to a hypercoagulable tendency. Reading protein linkage alongside rouleau severity lets the analyst gauge how 'sticky' the blood terrain is. A heavily linked, fibrin-rich field is interpreted as elevated circulatory/cardiovascular wellness risk warranting terrain support.",
      },
      {
        title: "Blood Plaque Formations (Stages I-III)",
        content:
          "The NuLife library stages plaque formations across three progressive stages, reflecting increasing organisation and severity of deposits in the blood. Stage I represents early formation; Stage III the most developed. Tracking which stage predominates gives a sense of chronicity and trajectory, and provides a concrete, repeatable marker to re-assess after a member follows a terrain-support strategy.",
      },
    ],
    keyPoints: [
      "Healthy plasma is clear with minimal protein structure.",
      "Fibrin strands, filits and spicules indicate coagulation-cascade activation and inflammation.",
      "Protein linkage reflects how 'sticky'/hypercoagulable the blood terrain is.",
      "Read fibrin and protein linkage together with rouleau severity.",
      "Plaque formations are staged I-III to track severity and chronicity.",
    ],
    quiz: {
      title: "Coagulation & Fibrin — Knowledge Check",
      description: "Confirm interpretation of fibrin, protein linkage and plaque staging.",
      questions: [
        {
          text: "Fibrin strands and spicules in the plasma most directly indicate:",
          explanation: "They reflect activation of the coagulation cascade and an inflammatory/liver-stressed terrain.",
          answers: [
            { text: "Healthy clear plasma", isCorrect: false },
            { text: "Coagulation-cascade activation/inflammation", isCorrect: true },
            { text: "High zeta potential", isCorrect: false },
            { text: "Iron deficiency", isCorrect: false },
          ],
        },
        {
          text: "How many progressive stages does the NuLife library use for plaque formations?",
          explanation: "Plaque formations are catalogued across three stages (I, II, III).",
          answers: [
            { text: "Two", isCorrect: false },
            { text: "Three", isCorrect: true },
            { text: "Five", isCorrect: false },
            { text: "Seven", isCorrect: false },
          ],
        },
        {
          text: "Protein-linkage reading is best interpreted alongside which other finding?",
          explanation: "Protein linkage and rouleau severity together gauge how sticky/hypercoagulable the terrain is.",
          answers: [
            { text: "Rouleau/aggregation severity", isCorrect: true },
            { text: "The dried-blood ring number", isCorrect: false },
            { text: "Eosinophil count", isCorrect: false },
            { text: "Cover-slip thickness", isCorrect: false },
          ],
        },
        {
          text: "A dense fibrin network across the field suggests:",
          explanation: "Dense fibrin indicates a strongly hypercoagulable picture and elevated circulatory wellness risk.",
          answers: [
            { text: "A healthy, low-risk terrain", isCorrect: false },
            { text: "A hypercoagulable, higher-risk terrain", isCorrect: true },
            { text: "Dehydration only", isCorrect: false },
            { text: "Normal post-meal change", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "Nutritional Markers & Terrain Assessment",
    slug: "nulife-nutritional-terrain",
    description:
      "Using live blood analysis to assess nutritional status and biological terrain. Covers chylous material (fat digestion), crystal formations (metabolic disturbance), red crystals (toxicity), hemolysis, symplasts, and the red ball test. Integration of pH/rH2/resistivity terrain markers with microscopy findings.",
    category: "live_blood_analysis",
    sortOrder: 107,
    duration: "60 min",
    difficulty: "advanced",
    sections: [
      {
        title: "Digestive & Lipid Markers",
        content:
          "Chylous material (chylomicrons) appears as fat globules in the plasma and reflects recent fat intake or impaired fat digestion — timing of the sample relative to meals matters, so fasting context is recorded. Crystal formations in the plasma indicate metabolic disturbance; their shape and abundance guide interpretation. These markers connect microscopy directly to the member's digestion and metabolism.",
      },
      {
        title: "Toxicity & Metabolic Markers",
        content:
          "Red crystals are associated with toxicity, while general blood crystals point to metabolic or mineral imbalance (for example uric-acid-type needles). Hemolysis — visible red cell destruction — signals oxidative or membrane stress. Symplasts are abnormal merged/colloidal protein masses read as a terrain-degradation marker. Each is a distinct NuLife reference sample, ensuring consistent naming and AI matching.",
      },
      {
        title: "Integrating pH / rH2 / Resistivity Terrain",
        content:
          "NuLife integrates microscopy with biological-terrain measurements: pH (acid-alkaline balance), rH2 (oxidative-reductive state) and resistivity (mineral/electrolyte load). A microscopy picture of crystals and aggregation is far more meaningful when correlated with an acidic, oxidised, mineral-poor terrain reading. The capstone skill is synthesising visual findings with these numeric terrain markers into one coherent wellness narrative for the member.",
      },
    ],
    keyPoints: [
      "Chylous material (chylomicrons) = fat globules; record fasting context.",
      "Crystal formations indicate metabolic disturbance; red crystals link to toxicity.",
      "Hemolysis signals oxidative/membrane stress; symplasts mark terrain degradation.",
      "Terrain numbers: pH (acid-alkaline), rH2 (redox), resistivity (mineral load).",
      "The capstone skill is synthesising visual findings with terrain measurements.",
    ],
    quiz: {
      title: "Nutritional & Terrain Markers — Knowledge Check",
      description: "Verify integration of nutritional findings with biological-terrain measurements.",
      questions: [
        {
          text: "Chylous material (chylomicrons) in plasma chiefly reflects:",
          explanation: "Chylomicrons are fat globules reflecting recent fat intake or impaired fat digestion; fasting context matters.",
          answers: [
            { text: "Recent fat intake / fat digestion", isCorrect: true },
            { text: "Iron deficiency", isCorrect: false },
            { text: "Bacterial infection", isCorrect: false },
            { text: "High zeta potential", isCorrect: false },
          ],
        },
        {
          text: "In NuLife terrain analysis, rH2 represents:",
          explanation: "rH2 is the oxidative-reductive (redox) state of the terrain.",
          answers: [
            { text: "Acid-alkaline balance", isCorrect: false },
            { text: "Oxidative-reductive (redox) state", isCorrect: true },
            { text: "Mineral/electrolyte load", isCorrect: false },
            { text: "Blood pressure", isCorrect: false },
          ],
        },
        {
          text: "Red crystals in the NuLife library are most associated with:",
          explanation: "Red crystals are catalogued as a toxicity-associated finding.",
          answers: [
            { text: "Toxicity", isCorrect: true },
            { text: "Healthy hydration", isCorrect: false },
            { text: "High oxygen delivery", isCorrect: false },
            { text: "Normal fasting state", isCorrect: false },
          ],
        },
        {
          text: "Why record the member's fasting status before LBA?",
          explanation: "Fat globules (chylomicrons) appear after meals, so fasting context is needed to interpret lipid markers correctly.",
          answers: [
            { text: "To set the microscope magnification", isCorrect: false },
            { text: "Because post-meal chylomicrons affect lipid interpretation", isCorrect: true },
            { text: "To choose the stain colour", isCorrect: false },
            { text: "It has no effect on findings", isCorrect: false },
          ],
        },
      ],
    },
  },
];

// ---------------------------------------------------------------------------
// DRY BLOOD ANALYSIS (OST) MODULES
// ---------------------------------------------------------------------------

const nulifeDryBloodModules: NuLifeModuleData[] = [
  {
    title: "Introduction to Dry Blood Analysis (OST)",
    slug: "nulife-ost-introduction",
    description:
      "History and principles of the Oxidative Stress Test (OST). Learn the Bradford variable projection / HLB test methodology, proper sample collection technique (8 layers), slide preparation, and the science of fibrin polymerization patterns in dried blood.",
    category: "dry_blood_analysis",
    sortOrder: 200,
    duration: "45 min",
    difficulty: "beginner",
    sections: [
      {
        title: "What OST / HLB Measures",
        content:
          "The Oxidative Stress Test (OST), also known historically as the Bradford variable projection or HLB (Heitan-LaGarde-Bradford) test, examines a drop of blood that has been allowed to clot and dry on a slide. Unlike live blood, the dried clot is stable and is read for its pattern of fibrin polymerisation. The central indicator is the white spaces or 'lacunae' within the otherwise tightly knit clot, which are interpreted as markers of oxidative stress and free-radical activity.",
      },
      {
        title: "Bradford Variable Projection & Fibrin Polymerisation",
        content:
          "As blood clots, fibrin polymerises into a connected mesh. In a healthy, low-oxidative sample the mesh is tight and continuous with few gaps. Under oxidative stress, polymerisation is disrupted and clear, protein-poor pools (lacunae / polymerised protein puddles) form. The OST therefore reads the integrity of the fibrin net as a proxy for systemic oxidative burden — the more and larger the gaps, the greater the indicated stress.",
      },
      {
        title: "Sample Collection: The Layered Technique",
        content:
          "OST uses a multi-layer collection: successive drops are touched to the same area of the slide to build up to eight layers, capturing blood from progressively deeper draws. Each layer corresponds to a different depth of assessment, and reading the layers together gives a fuller picture than a single drop. Correct technique — clean lance, controlled successive touches, even drying — is essential, because uneven layering produces artifact that mimics pathology.",
      },
    ],
    keyPoints: [
      "OST/HLB reads a clotted, dried blood drop — stable, unlike live blood.",
      "The key indicator is lacunae (white gaps) in the fibrin polymerisation mesh.",
      "Tight continuous fibrin = low oxidative stress; gaps = higher oxidative stress.",
      "Collection builds up to eight successive layers on the slide.",
      "Even drying and clean technique prevent artifact that mimics pathology.",
    ],
    quiz: {
      title: "Intro to Dry Blood (OST) — Knowledge Check",
      description: "Verify the fundamentals of the OST/HLB dried-blood method.",
      questions: [
        {
          text: "The OST is read primarily from which feature of the dried clot?",
          explanation: "OST reads the fibrin polymerisation pattern, especially lacunae (white gaps) indicating oxidative stress.",
          answers: [
            { text: "The colour of the plasma", isCorrect: false },
            { text: "Lacunae/gaps in the fibrin polymerisation", isCorrect: true },
            { text: "The motion of the cells", isCorrect: false },
            { text: "The number of white cells", isCorrect: false },
          ],
        },
        {
          text: "A tight, continuous fibrin mesh with few gaps indicates:",
          explanation: "Tight continuous polymerisation reflects a low-oxidative-stress sample.",
          answers: [
            { text: "High oxidative stress", isCorrect: false },
            { text: "Low oxidative stress", isCorrect: true },
            { text: "Active infection", isCorrect: false },
            { text: "Dehydration artifact", isCorrect: false },
          ],
        },
        {
          text: "How many layers does the standard OST collection build up?",
          explanation: "The technique builds up to eight successive layers on the slide.",
          answers: [
            { text: "Two", isCorrect: false },
            { text: "Four", isCorrect: false },
            { text: "Eight", isCorrect: true },
            { text: "Twelve", isCorrect: false },
          ],
        },
        {
          text: "Another historical name for the OST is the:",
          explanation: "OST is also known as the Bradford variable projection or HLB (Heitan-LaGarde-Bradford) test.",
          answers: [
            { text: "HLB / Bradford test", isCorrect: true },
            { text: "Zeta potential test", isCorrect: false },
            { text: "Complete blood count", isCorrect: false },
            { text: "Red ball test", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "The 8-Ring System: Anatomy of the Dried Blood Drop",
    slug: "nulife-ost-ring-system",
    description:
      "Comprehensive mapping of the 7-ring system plus center. Ring 1: Skin, head, neck, metals toxicity. Ring 2: Lymphatic and circulatory systems. Ring 3: Lymph nodes, edema. Ring 4: Lungs, breast, hormones. Rings 5-6: Kidneys, liver, spleen, colon, gallbladder. Ring 7/Center: Reproductive organs.",
    category: "dry_blood_analysis",
    sortOrder: 201,
    duration: "60 min",
    difficulty: "intermediate",
    sections: [
      {
        title: "Anatomy of the Dried Blood Drop",
        content:
          "When a drop dries it forms concentric zones from the outer edge toward the centre. NuLife maps these as seven rings plus the centre, each corresponding to a body region. The outer rings reflect more external/structural systems and the inner rings/centre reflect deeper internal organs. Orientating yourself to this radial map is the prerequisite for all dried-blood interpretation.",
      },
      {
        title: "Ring-by-Ring Mapping",
        content:
          "Ring 1 (outermost): skin, head, neck and metals toxicity. Ring 2: lymphatic and circulatory systems. Ring 3: lymph nodes and edema. Ring 4: lungs, breast and hormones. Rings 5-6: kidneys, liver, spleen, colon and gallbladder. Ring 7 and the centre: reproductive organs. A finding's ring location is therefore the first clue to which system the indicated stress relates to.",
      },
      {
        title: "Reading Ring Boundaries",
        content:
          "Healthy samples show clean, continuous ring boundaries. Disruptions — breaks, dark intrusions, or lacunae concentrated in a specific ring — localise the indicated stress to that ring's system. The analyst reads both where a disturbance sits (which ring) and what it looks like (gap, dark spot, wave), combining location with morphology, which is developed further in the PPP-patterns module.",
      },
    ],
    keyPoints: [
      "The dried drop forms seven concentric rings plus a centre.",
      "Outer rings = external/structural systems; inner rings/centre = deep organs.",
      "Ring 1: skin/head/neck/metals; Ring 4: lungs/breast/hormones; Centre: reproductive.",
      "Finding location (which ring) is the first clue to the system involved.",
      "Combine ring location with morphology (gap, dark spot, wave) to interpret.",
    ],
    quiz: {
      title: "8-Ring System — Knowledge Check",
      description: "Confirm you can map dried-blood rings to body systems.",
      questions: [
        {
          text: "Ring 1 (the outermost ring) corresponds to:",
          explanation: "Ring 1 maps to skin, head, neck and metals toxicity.",
          answers: [
            { text: "Reproductive organs", isCorrect: false },
            { text: "Skin, head, neck and metals toxicity", isCorrect: true },
            { text: "Kidneys and liver", isCorrect: false },
            { text: "Lungs and breast", isCorrect: false },
          ],
        },
        {
          text: "The centre of the dried drop corresponds to:",
          explanation: "Ring 7 and the centre map to the reproductive organs.",
          answers: [
            { text: "Reproductive organs", isCorrect: true },
            { text: "Skin and head", isCorrect: false },
            { text: "Lymphatic system", isCorrect: false },
            { text: "Lungs", isCorrect: false },
          ],
        },
        {
          text: "How many rings (plus centre) does the NuLife OST map use?",
          explanation: "The system uses seven rings plus the centre.",
          answers: [
            { text: "Three rings plus centre", isCorrect: false },
            { text: "Seven rings plus centre", isCorrect: true },
            { text: "Ten rings plus centre", isCorrect: false },
            { text: "Five rings, no centre", isCorrect: false },
          ],
        },
        {
          text: "What does a finding's ring location primarily tell the analyst?",
          explanation: "Ring location is the first clue to which body system the indicated stress relates to.",
          answers: [
            { text: "The member's blood type", isCorrect: false },
            { text: "Which body system the stress relates to", isCorrect: true },
            { text: "The exact oxidative number", isCorrect: false },
            { text: "The time since collection", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "Layer Analysis: 8 Layers of the OST",
    slug: "nulife-ost-layers",
    description:
      "Understanding the significance of each of the 8 dried blood layers. Layers 1-2: External body conditions (skin, lymph, brain, extremities). Layers 3-5: Lung, breast, hormonal conditions. Layers 6-8: Internal organs (kidneys, liver, reproductive). Correlation between layer depth and organ system assessment.",
    category: "dry_blood_analysis",
    sortOrder: 202,
    duration: "45 min",
    difficulty: "intermediate",
    sections: [
      {
        title: "Why 8 Layers",
        content:
          "Where the ring system divides the drop radially, the layer system divides the assessment by depth: eight successive drops build a layered sample. Each layer is read as a separate window, and comparing layers reveals whether a finding is superficial or runs deep. Together the ring (location) and layer (depth) systems form a two-dimensional map of the dried sample.",
      },
      {
        title: "Layer-to-Organ Correlation",
        content:
          "Layers 1-2 reflect external body conditions: skin, lymph, brain and the extremities. Layers 3-5 reflect lung, breast and hormonal conditions. Layers 6-8 reflect deep internal organs: kidneys, liver and reproductive systems. A disturbance appearing only in the deeper layers is interpreted differently from one present across all layers.",
      },
      {
        title: "Depth & Chronicity",
        content:
          "Layer depth also carries information about chronicity and severity. Findings that persist through multiple layers suggest a more established, systemic terrain pattern, whereas a finding confined to a single layer may be more localised or recent. The analyst reads the progression across layers, not just any single layer in isolation.",
      },
    ],
    keyPoints: [
      "The layer system divides the assessment by depth (eight successive drops).",
      "Layers 1-2: external (skin, lymph, brain, extremities).",
      "Layers 3-5: lung, breast, hormonal conditions.",
      "Layers 6-8: deep organs (kidneys, liver, reproductive).",
      "Findings persisting across layers suggest more established/systemic patterns.",
    ],
    quiz: {
      title: "OST Layer Analysis — Knowledge Check",
      description: "Verify how dried-blood layers map to depth and organ systems.",
      questions: [
        {
          text: "The layer system primarily divides the OST assessment by:",
          explanation: "Layers divide the assessment by depth, complementing the radial ring map.",
          answers: [
            { text: "Colour", isCorrect: false },
            { text: "Depth", isCorrect: true },
            { text: "Temperature", isCorrect: false },
            { text: "Magnification", isCorrect: false },
          ],
        },
        {
          text: "Deep internal organs (kidneys, liver, reproductive) are reflected in which layers?",
          explanation: "Layers 6-8 reflect the deep internal organs.",
          answers: [
            { text: "Layers 1-2", isCorrect: false },
            { text: "Layers 3-5", isCorrect: false },
            { text: "Layers 6-8", isCorrect: true },
            { text: "Only the centre", isCorrect: false },
          ],
        },
        {
          text: "A finding persisting through multiple layers suggests:",
          explanation: "Persistence across layers suggests a more established, systemic terrain pattern.",
          answers: [
            { text: "A recent, localised change", isCorrect: false },
            { text: "An established/systemic pattern", isCorrect: true },
            { text: "A collection artifact only", isCorrect: false },
            { text: "Nothing of significance", isCorrect: false },
          ],
        },
        {
          text: "Layers 1-2 reflect which conditions?",
          explanation: "Layers 1-2 reflect external body conditions: skin, lymph, brain and extremities.",
          answers: [
            { text: "External conditions (skin, lymph, brain, extremities)", isCorrect: true },
            { text: "Reproductive organs", isCorrect: false },
            { text: "Liver and kidneys", isCorrect: false },
            { text: "Hormonal organs only", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "PPP Patterns & Oxidative Stress Indicators",
    slug: "nulife-ost-ppp-patterns",
    description:
      "Reading polymerized protein puddles (PPPs) and their clinical significance by ring location. Normal vs abnormal fibrin polymerization. Clear lacunae indicating oxidative stress. Dark spots indicating heavy metal toxicity. Pattern interpretation methodology and clinical correlation.",
    category: "dry_blood_analysis",
    sortOrder: 203,
    duration: "60 min",
    difficulty: "intermediate",
    sections: [
      {
        title: "Polymerised Protein Puddles (PPP)",
        content:
          "Polymerised protein puddles (PPPs) are the clear, protein-poor pools that interrupt the fibrin net. They are the central diagnostic feature of the OST. A near-absence of PPPs indicates well-organised polymerisation (low stress); abundant, large PPPs indicate disrupted polymerisation. The size, number and ring location of PPPs are read together to build the assessment.",
      },
      {
        title: "Lacunae & Oxidative Stress",
        content:
          "Clear lacunae (white gaps) are interpreted as markers of oxidative stress and free-radical burden. The greater the lacunae, the higher the indicated oxidative load. Because the ring system localises findings, lacunae concentrated in a particular ring point the oxidative stress toward that ring's system — for example lacunae in Ring 4 relate to the lung/breast/hormonal zone.",
      },
      {
        title: "Dark Spots & Heavy Metals",
        content:
          "Whereas clear lacunae indicate oxidative stress, dark spots are interpreted as markers of heavy-metal toxicity, especially when seen in the outer rings (Ring 1 carries the metals-toxicity association). Distinguishing clear gaps from dark intrusions is therefore a core interpretive skill, because the two carry different meanings and different wellness implications.",
      },
    ],
    keyPoints: [
      "PPPs (polymerised protein puddles) are the central OST feature.",
      "Clear lacunae (white gaps) indicate oxidative stress / free-radical burden.",
      "Dark spots indicate heavy-metal toxicity, especially in the outer rings.",
      "Distinguishing clear gaps from dark intrusions changes the interpretation.",
      "PPP size, number and ring location are read together.",
    ],
    quiz: {
      title: "PPP & Oxidative Stress — Knowledge Check",
      description: "Confirm interpretation of PPPs, lacunae and dark spots.",
      questions: [
        {
          text: "Clear lacunae (white gaps) in the OST are interpreted as markers of:",
          explanation: "Clear lacunae indicate oxidative stress and free-radical burden.",
          answers: [
            { text: "Heavy-metal toxicity", isCorrect: false },
            { text: "Oxidative stress", isCorrect: true },
            { text: "Healthy polymerisation", isCorrect: false },
            { text: "Dehydration", isCorrect: false },
          ],
        },
        {
          text: "Dark spots in the OST most indicate:",
          explanation: "Dark spots are interpreted as heavy-metal toxicity markers, especially in outer rings.",
          answers: [
            { text: "Oxidative stress", isCorrect: false },
            { text: "Heavy-metal toxicity", isCorrect: true },
            { text: "Normal fibrin", isCorrect: false },
            { text: "Recent meal", isCorrect: false },
          ],
        },
        {
          text: "PPP stands for:",
          explanation: "PPP = polymerised protein puddles, the clear protein-poor pools that interrupt the fibrin net.",
          answers: [
            { text: "Polymerised protein puddles", isCorrect: true },
            { text: "Plasma platelet panel", isCorrect: false },
            { text: "Peripheral protein profile", isCorrect: false },
            { text: "Primary parasite phase", isCorrect: false },
          ],
        },
        {
          text: "Lacunae concentrated in a single ring suggest the oxidative stress relates to:",
          explanation: "Because the ring system localises findings, ring-specific lacunae point to that ring's body system.",
          answers: [
            { text: "Every body system equally", isCorrect: false },
            { text: "The body system mapped to that ring", isCorrect: true },
            { text: "Collection artifact", isCorrect: false },
            { text: "Blood type", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "Organ-Specific Patterns in OST",
    slug: "nulife-ost-organ-patterns",
    description:
      "Identifying organ-specific stress patterns in dried blood. Heart stress patterns, thyroid/adrenal indicators, head and neck involvement, reproductive system signs, kidney/liver/gallbladder stress markers. Correlation between ring location and specific organ dysfunction.",
    category: "dry_blood_analysis",
    sortOrder: 204,
    duration: "60 min",
    difficulty: "advanced",
    sections: [
      {
        title: "Cardiac, Thyroid & Adrenal Signatures",
        content:
          "Building on the ring/layer maps, this module reads organ-specific stress signatures. Cardiac stress patterns and thyroid/adrenal (hormonal) indicators are localised using the hormonal/circulatory rings and layers. The analyst correlates the ring location with the morphology of the disturbance to attribute indicated stress to a specific organ system rather than a generic 'stress' label.",
      },
      {
        title: "Head/Neck & Reproductive Zones",
        content:
          "Head and neck involvement is read from the outer ring (Ring 1), while reproductive-system signs are read from Ring 7 and the centre. Recognising these zone-specific patterns lets the analyst note, for example, head/neck oxidative load distinct from reproductive-zone stress, which would carry quite different wellness implications.",
      },
      {
        title: "Kidney, Liver & Gallbladder Markers",
        content:
          "Kidney, liver, spleen, colon and gallbladder stress markers are localised to Rings 5-6 and the deeper layers (6-8). Liver/gallbladder patterns are especially important because of their link to detoxification and to the fibrin/coagulation findings from the live-blood side. Cross-referencing these dried-blood markers with live-blood fibrin and crystal findings strengthens the overall interpretation.",
      },
    ],
    keyPoints: [
      "Organ-specific signatures combine ring location with disturbance morphology.",
      "Hormonal (thyroid/adrenal) and cardiac patterns use the circulatory/hormonal zones.",
      "Head/neck = Ring 1; reproductive = Ring 7/centre.",
      "Kidney/liver/spleen/colon/gallbladder = Rings 5-6 and deeper layers.",
      "Cross-reference liver/gallbladder markers with live-blood fibrin findings.",
    ],
    quiz: {
      title: "Organ-Specific OST Patterns — Knowledge Check",
      description: "Verify attribution of dried-blood findings to organ systems.",
      questions: [
        {
          text: "Reproductive-system signs in the OST are read from:",
          explanation: "Reproductive signs map to Ring 7 and the centre of the dried drop.",
          answers: [
            { text: "Ring 1 (outer)", isCorrect: false },
            { text: "Ring 7 and the centre", isCorrect: true },
            { text: "Ring 2", isCorrect: false },
            { text: "The slide edge", isCorrect: false },
          ],
        },
        {
          text: "Liver and gallbladder markers are localised to which rings?",
          explanation: "Kidney/liver/spleen/colon/gallbladder map to Rings 5-6 (and deeper layers).",
          answers: [
            { text: "Rings 5-6", isCorrect: true },
            { text: "Ring 1", isCorrect: false },
            { text: "Centre only", isCorrect: false },
            { text: "Ring 3", isCorrect: false },
          ],
        },
        {
          text: "Why cross-reference liver/gallbladder OST markers with live-blood findings?",
          explanation: "Liver/gallbladder relate to detoxification and tie to live-blood fibrin/coagulation and crystal findings, strengthening interpretation.",
          answers: [
            { text: "To replace the live-blood test", isCorrect: false },
            { text: "Because they corroborate fibrin/detox findings", isCorrect: true },
            { text: "To measure blood pressure", isCorrect: false },
            { text: "There is no reason to", isCorrect: false },
          ],
        },
        {
          text: "Organ-specific attribution combines ring location with:",
          explanation: "Attribution combines where the disturbance sits (ring) with what it looks like (morphology).",
          answers: [
            { text: "The disturbance's morphology", isCorrect: true },
            { text: "The member's age only", isCorrect: false },
            { text: "The slide's serial number", isCorrect: false },
            { text: "The room temperature", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "Toxicity & Degenerative Patterns",
    slug: "nulife-ost-toxicity-degeneration",
    description:
      "Recognition of metals toxicity patterns (dark shadows, waves at edges), degenerative stress indicators, calcium spoke formations, cracked patterns indicating severe oxidative burden. Fungal and parasitic signatures in dried blood. Post-inflammatory patterns and reproductive zone analysis.",
    category: "dry_blood_analysis",
    sortOrder: 205,
    duration: "45 min",
    difficulty: "advanced",
    sections: [
      {
        title: "Metals Toxicity Signatures",
        content:
          "Metals toxicity in dried blood presents as dark shadows and waves, often at the edges and outer rings. These darker intrusions are distinguished from clear oxidative lacunae (covered in PPP patterns). The location and extent of dark waves indicate how prominent the metals-toxicity picture is within the overall terrain.",
      },
      {
        title: "Degenerative & Calcium Spoke Patterns",
        content:
          "Severe oxidative burden produces degenerative signatures: calcium spoke formations (radiating spoke-like lines) and cracked patterns where polymerisation has broken down extensively. These advanced patterns indicate a long-standing, heavy terrain stress and are read as the dried-blood equivalent of the late developmental forms seen in live blood.",
      },
      {
        title: "Fungal & Parasitic Signatures",
        content:
          "Dried blood can also show fungal and parasitic signatures, alongside post-inflammatory patterns and reproductive-zone findings. These connect the OST directly to the cyclogeny and parasites material from the live-blood track: a fungal signature in dried blood corroborates advanced cyclogeny findings in live blood, giving the analyst two independent lines of evidence.",
      },
    ],
    keyPoints: [
      "Metals toxicity = dark shadows/waves, often at edges/outer rings.",
      "Calcium spoke formations and cracked patterns indicate severe oxidative/degenerative burden.",
      "Distinguish dark metals intrusions from clear oxidative lacunae.",
      "Dried blood can show fungal/parasitic and post-inflammatory signatures.",
      "Fungal dried-blood signatures corroborate advanced live-blood cyclogeny findings.",
    ],
    quiz: {
      title: "Toxicity & Degeneration — Knowledge Check",
      description: "Confirm recognition of toxicity and degenerative dried-blood patterns.",
      questions: [
        {
          text: "Metals toxicity in dried blood typically presents as:",
          explanation: "Metals toxicity shows as dark shadows and waves, often at the edges/outer rings.",
          answers: [
            { text: "Clear white lacunae", isCorrect: false },
            { text: "Dark shadows and waves", isCorrect: true },
            { text: "Coin-stacked cells", isCorrect: false },
            { text: "Fat globules", isCorrect: false },
          ],
        },
        {
          text: "Calcium spoke formations and cracked patterns indicate:",
          explanation: "These degenerative signatures indicate severe, long-standing oxidative burden.",
          answers: [
            { text: "A healthy sample", isCorrect: false },
            { text: "Severe oxidative/degenerative burden", isCorrect: true },
            { text: "Recent fat intake", isCorrect: false },
            { text: "High zeta potential", isCorrect: false },
          ],
        },
        {
          text: "A fungal signature in dried blood is most valuable because it:",
          explanation: "It corroborates advanced cyclogeny/fungal findings from live blood, providing a second line of evidence.",
          answers: [
            { text: "Replaces the need for live blood", isCorrect: false },
            { text: "Corroborates advanced live-blood cyclogeny findings", isCorrect: true },
            { text: "Measures hydration", isCorrect: false },
            { text: "Sets the ring count", isCorrect: false },
          ],
        },
        {
          text: "Dark intrusions versus clear lacunae differ in that:",
          explanation: "Clear lacunae indicate oxidative stress while dark intrusions indicate metals toxicity — different meanings.",
          answers: [
            { text: "They mean the same thing", isCorrect: false },
            { text: "Clear = oxidative stress; dark = metals toxicity", isCorrect: true },
            { text: "Both indicate healthy terrain", isCorrect: false },
            { text: "Both are always artifact", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "Four Stages of Disease Progression in OST",
    slug: "nulife-ost-disease-stages",
    description:
      "Understanding the four progressive stages of disease as revealed by dried blood analysis. From early stress patterns through inflammatory response to degenerative breakdown. Edge analysis, lake formations, lake filling patterns, and dark wave interpretation. Tight polymerization vs disrupted patterns.",
    category: "dry_blood_analysis",
    sortOrder: 206,
    duration: "60 min",
    difficulty: "advanced",
    sections: [
      {
        title: "The Four-Stage Model",
        content:
          "NuLife frames dried-blood findings along a four-stage progression of terrain decline: early stress, inflammatory response, and on toward degenerative breakdown. Each stage corresponds to increasingly disrupted polymerisation — from a near-intact fibrin net with minor lacunae, through moderate puddling, to extensive lake formation and structural breakdown. Staging gives the member a trajectory, not just a snapshot.",
      },
      {
        title: "Edge, Lake & Wave Analysis",
        content:
          "Three reading techniques refine the stage assessment. Edge analysis examines the outer margin where early changes often appear. Lake formations are large coalesced clear areas; 'lake filling' describes whether those lakes are empty or filling in, indicating direction of change. Dark wave interpretation reads sweeping dark bands as toxicity/degenerative involvement. Together these locate the sample on the four-stage scale.",
      },
      {
        title: "Polymerisation Integrity",
        content:
          "The unifying theme is polymerisation integrity: tight, continuous polymerisation is the healthy baseline, and progressive disruption marks advancing stages. Because the OST is repeatable and stable, re-testing over time lets the analyst show whether a member's terrain is trending toward tighter (improving) or more disrupted (declining) polymerisation — a powerful, concrete progress marker.",
      },
    ],
    keyPoints: [
      "Findings are staged along a four-stage terrain-decline progression.",
      "Stages map to increasing polymerisation disruption (lacunae to lakes to breakdown).",
      "Edge analysis catches early outer-margin changes.",
      "Lake formation/filling and dark waves refine the stage.",
      "Re-testing tracks whether polymerisation is tightening (improving) or disrupting (declining).",
    ],
    quiz: {
      title: "Disease Progression Stages — Knowledge Check",
      description: "Verify the four-stage model and edge/lake/wave reading.",
      questions: [
        {
          text: "How many progressive stages does the OST disease-progression model use?",
          explanation: "NuLife frames dried-blood findings along four progressive stages.",
          answers: [
            { text: "Two", isCorrect: false },
            { text: "Four", isCorrect: true },
            { text: "Seven", isCorrect: false },
            { text: "Ten", isCorrect: false },
          ],
        },
        {
          text: "Edge analysis is used to detect:",
          explanation: "Edge analysis examines the outer margin where early changes often first appear.",
          answers: [
            { text: "Reproductive findings only", isCorrect: false },
            { text: "Early changes at the outer margin", isCorrect: true },
            { text: "The exact white-cell count", isCorrect: false },
            { text: "Blood type", isCorrect: false },
          ],
        },
        {
          text: "The unifying indicator across all four stages is:",
          explanation: "Polymerisation integrity — tight and continuous (healthy) versus progressively disrupted (advancing).",
          answers: [
            { text: "Polymerisation integrity", isCorrect: true },
            { text: "Plasma colour", isCorrect: false },
            { text: "Cell motility", isCorrect: false },
            { text: "Slide temperature", isCorrect: false },
          ],
        },
        {
          text: "Because the OST is stable and repeatable, re-testing allows the analyst to:",
          explanation: "Re-testing shows whether polymerisation is tightening (improving) or becoming more disrupted (declining).",
          answers: [
            { text: "Track terrain trajectory over time", isCorrect: true },
            { text: "Diagnose a specific disease", isCorrect: false },
            { text: "Measure exact metal concentrations", isCorrect: false },
            { text: "Replace all other assessment", isCorrect: false },
          ],
        },
      ],
    },
  },
  {
    title: "Clinical Integration: Live + Dry Blood Combined Analysis",
    slug: "nulife-ost-clinical-integration",
    description:
      "Combining live blood analysis findings with dry blood OST patterns for comprehensive member wellness assessment. Case study approach correlating rouleau, cyclogeny findings, and WBC patterns with OST ring/layer analysis. Building complete biological terrain profiles and protocol recommendations.",
    category: "dry_blood_analysis",
    sortOrder: 207,
    duration: "90 min",
    difficulty: "advanced",
    sections: [
      {
        title: "Correlating Live + Dry Findings",
        content:
          "The capstone skill is synthesis. Live blood reveals real-time cell behaviour (rouleau, zeta potential, WBC vitality, developmental forms); dried blood reveals stable, localisable patterns (rings, layers, PPPs, stage). Reading them together is powerful: rouleau and dense fibrin in live blood that coincide with lacunae and dark waves in dried blood tell a consistent story of oxidative, hypercoagulable terrain. Discrepancies are equally informative and prompt closer review.",
      },
      {
        title: "Building a Biological Terrain Profile",
        content:
          "Using a case-study approach, the analyst assembles a complete biological terrain profile: live-blood morphology and developmental stage, dried-blood ring/layer/stage findings, and the pH/rH2/resistivity terrain numbers. The goal is one coherent narrative of the member's terrain — its dominant stresses, the systems most involved, and the direction of travel — rather than a list of isolated findings.",
      },
      {
        title: "Recommendations & Member Communication (PMA Scope)",
        content:
          "Within a Private Membership Association, findings are shared member-to-member as educational wellness information, never as medical diagnosis, prescription or treatment. The analyst frames observations as terrain-support strategy and lifestyle/nutritional education, documents the member's understanding, and recommends sensible re-assessment intervals (the OST's stability makes it ideal for follow-up). Serious or out-of-scope findings are referred appropriately. This module issues the combined NuLife certification on successful completion.",
      },
    ],
    keyPoints: [
      "Synthesis of live (behavioural) and dried (localisable) findings is the capstone skill.",
      "Consistent live+dry findings reinforce the terrain story; discrepancies prompt review.",
      "A terrain profile combines morphology, ring/layer/stage and pH/rH2/resistivity.",
      "Within a PMA, findings are educational wellness information, not diagnosis/treatment.",
      "The OST's stability makes it ideal for documented re-assessment over time.",
    ],
    quiz: {
      title: "Clinical Integration — Knowledge Check",
      description: "Confirm you can synthesise live and dried findings within PMA scope.",
      questions: [
        {
          text: "What is the capstone skill of this module?",
          explanation: "Synthesising live-blood (behavioural) and dried-blood (localisable) findings into one coherent terrain narrative.",
          answers: [
            { text: "Memorising reference ranges", isCorrect: false },
            { text: "Synthesising live and dried findings", isCorrect: true },
            { text: "Operating the centrifuge", isCorrect: false },
            { text: "Staining slides", isCorrect: false },
          ],
        },
        {
          text: "Within a PMA, blood-analysis findings are appropriately framed as:",
          explanation: "Findings are shared as educational wellness information, never as medical diagnosis, prescription or treatment.",
          answers: [
            { text: "A formal medical diagnosis", isCorrect: false },
            { text: "Educational wellness information", isCorrect: true },
            { text: "A prescription for medication", isCorrect: false },
            { text: "A guaranteed cure plan", isCorrect: false },
          ],
        },
        {
          text: "A complete biological terrain profile combines morphology, ring/layer/stage and:",
          explanation: "It also incorporates the pH/rH2/resistivity terrain measurements.",
          answers: [
            { text: "pH/rH2/resistivity terrain numbers", isCorrect: true },
            { text: "The member's credit score", isCorrect: false },
            { text: "Room humidity", isCorrect: false },
            { text: "Microscope brand", isCorrect: false },
          ],
        },
        {
          text: "Why is the OST especially suited to follow-up re-assessment?",
          explanation: "The dried sample is stable and repeatable, so changes in polymerisation can be compared over time.",
          answers: [
            { text: "It is stable and repeatable over time", isCorrect: true },
            { text: "It requires no sample", isCorrect: false },
            { text: "It gives an instant diagnosis", isCorrect: false },
            { text: "It cannot be re-tested", isCorrect: false },
          ],
        },
      ],
    },
  },
];

// ---------------------------------------------------------------------------
// TRACKS
// ---------------------------------------------------------------------------

const tracks: NuLifeTrackData[] = [
  {
    title: "NuLife Live Blood Analysis Certification",
    slug: "nulife-live-blood-certification",
    description:
      "Comprehensive certification course in Live Blood Analysis (LBA) using dark field microscopy. Based on the NuLife Sciences Blood Analysis Tutorial, covering RBC/WBC morphology, Enderlein's cyclogeny and pleomorphism, parasitic and fungal identification, coagulation assessment, and nutritional/terrain evaluation. 8 modules with graded quizzes leading to NuLife LBA certification. " +
      CROSSLINK_MARKER +
      " This NuLife Sciences discipline track pairs with the FFPMA Live Blood Analysis Practitioner certification: NuLife teaches the source tutorial's morphology and developmental (Enderlein) framework, while the FFPMA cert adds the official 5-zone clinical protocol and PMA compliance. Take both for full coverage; they are complementary, not duplicates.",
    estimatedDuration: "7 hours",
    difficulty: "intermediate",
    modules: nulifeLiveBloodModules,
  },
  {
    title: "NuLife Dry Blood Analysis (OST) Certification",
    slug: "nulife-dry-blood-ost-certification",
    description:
      "Certification course in Oxidative Stress Testing (OST) using dried blood analysis. Based on the NuLife Sciences Blood Analysis Tutorial, covering the 8-ring system, 8-layer methodology, PPP pattern interpretation, organ-specific stress markers, toxicity patterns, disease progression stages, and clinical integration with live blood findings. 8 modules with graded quizzes. " +
      CROSSLINK_MARKER +
      " This NuLife Sciences OST discipline track complements the FFPMA Live Blood Analysis Practitioner certification, which covers dry-layer testing within its broader clinical curriculum. The NuLife track goes deeper on the ring/layer/PPP methodology; the FFPMA cert provides the official protocol and PMA compliance.",
    estimatedDuration: "7.5 hours",
    difficulty: "intermediate",
    modules: nulifeDryBloodModules,
  },
];

// ---------------------------------------------------------------------------
// SEED FUNCTION
// ---------------------------------------------------------------------------

function quizIdForModule(moduleSlug: string): string {
  return `quiz-${moduleSlug}`;
}

function questionId(quizId: string, index: number): string {
  return `${quizId}-q${index + 1}`;
}

/**
 * Idempotently upsert a module by slug and (re)build its sections, key points
 * and quiz. Returns the module's resolved id so callers can wire up track
 * links and achievements regardless of whether the id is a pre-existing uuid.
 */
async function upsertModuleWithContent(mod: NuLifeModuleData): Promise<string> {
  const existing = await db
    .select({ id: trainingModules.id })
    .from(trainingModules)
    .where(eq(trainingModules.slug, mod.slug))
    .limit(1);

  let moduleId: string;
  const imageMap = NULIFE_MODULE_IMAGES[mod.slug];
  const baseFields = {
    title: mod.title,
    description: mod.description,
    category: mod.category,
    sortOrder: mod.sortOrder,
    duration: mod.duration,
    difficulty: mod.difficulty,
    imageUrl: nulifeImg(imageMap?.hero),
    instructorName: NULIFE_INSTRUCTOR,
    instructorTitle: NULIFE_INSTRUCTOR_TITLE,
    isInteractive: true,
    hasQuiz: true,
    isActive: true,
    requiresMembership: true,
    roleAccess: ["member", "doctor", "clinic", "admin", "trustee"],
    updatedAt: new Date(),
  };

  if (existing.length > 0) {
    moduleId = existing[0].id;
    await db.update(trainingModules).set(baseFields).where(eq(trainingModules.id, moduleId));
  } else {
    const [inserted] = await db
      .insert(trainingModules)
      .values({ slug: mod.slug, ...baseFields })
      .returning({ id: trainingModules.id });
    moduleId = inserted.id;
  }

  // Rebuild sections + key points (idempotent).
  await db.delete(trainingModuleSections).where(eq(trainingModuleSections.moduleId, moduleId));
  for (let i = 0; i < mod.sections.length; i++) {
    await db.insert(trainingModuleSections).values({
      moduleId,
      title: mod.sections[i].title,
      content: mod.sections[i].content,
      imageUrl: nulifeImg(imageMap?.sections?.[i]),
      sortOrder: i + 1,
    });
  }

  await db.delete(trainingModuleKeyPoints).where(eq(trainingModuleKeyPoints.moduleId, moduleId));
  for (let i = 0; i < mod.keyPoints.length; i++) {
    await db.insert(trainingModuleKeyPoints).values({
      moduleId,
      point: mod.keyPoints[i],
      sortOrder: i + 1,
    });
  }

  // Rebuild quiz (questions + answers + module link), keyed by stable ids.
  const quizId = quizIdForModule(mod.slug);
  const qIds = mod.quiz.questions.map((_, i) => questionId(quizId, i));
  if (qIds.length > 0) {
    await db.delete(quizAnswers).where(inArray(quizAnswers.questionId, qIds));
  }
  await db.delete(quizQuestions).where(eq(quizQuestions.quizId, quizId));
  await db.delete(moduleQuizzes).where(eq(moduleQuizzes.quizId, quizId));
  await db.delete(quizzes).where(eq(quizzes.id, quizId));

  await db.insert(quizzes).values({
    id: quizId,
    title: mod.quiz.title,
    slug: quizId,
    description: mod.quiz.description,
    difficulty: mod.difficulty === "beginner" ? "beginner" : mod.difficulty === "advanced" ? "advanced" : "intermediate",
    passingScore: PASSING_SCORE,
    questionsCount: mod.quiz.questions.length,
    isActive: true,
    requiresMembership: true,
    roleAccess: ["member", "doctor", "clinic", "admin", "trustee"],
  });

  await db.insert(moduleQuizzes).values({
    moduleId,
    quizId,
    sortOrder: 1,
    isRequired: true,
  });

  for (let qi = 0; qi < mod.quiz.questions.length; qi++) {
    const q = mod.quiz.questions[qi];
    const qId = questionId(quizId, qi);
    await db.insert(quizQuestions).values({
      id: qId,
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
        questionId: qId,
        answerText: q.answers[a].text,
        isCorrect: q.answers[a].isCorrect,
        sortOrder: a + 1,
      });
    }
  }

  return moduleId;
}

/** Idempotently upsert a track by slug, returning its resolved id. */
async function upsertTrack(track: NuLifeTrackData): Promise<string> {
  const existing = await db
    .select({ id: trainingTracks.id })
    .from(trainingTracks)
    .where(eq(trainingTracks.slug, track.slug))
    .limit(1);

  const baseFields = {
    title: track.title,
    description: track.description,
    department: NULIFE_DEPARTMENT,
    totalModules: track.modules.length,
    estimatedDuration: track.estimatedDuration,
    difficulty: track.difficulty,
    isActive: true,
    requiresMembership: true,
    roleAccess: ["member", "doctor", "clinic", "admin", "trustee"],
  };

  if (existing.length > 0) {
    await db.update(trainingTracks).set(baseFields).where(eq(trainingTracks.id, existing[0].id));
    return existing[0].id;
  }
  const [inserted] = await db
    .insert(trainingTracks)
    .values({ slug: track.slug, ...baseFields })
    .returning({ id: trainingTracks.id });
  return inserted.id;
}

/** Rebuild a track's module links in order (idempotent). */
async function rebuildTrackModules(trackId: string, moduleIds: string[]): Promise<void> {
  await db.delete(trackModules).where(eq(trackModules.trackId, trackId));
  for (let i = 0; i < moduleIds.length; i++) {
    await db.insert(trackModules).values({
      trackId,
      moduleId: moduleIds[i],
      sortOrder: i,
      isRequired: true,
    });
  }
}

/** (Re)build the achievement badges + completion certificate badge for a track. */
async function rebuildTrackAchievements(
  track: NuLifeTrackData,
  trackId: string,
  moduleIds: string[],
): Promise<void> {
  const names: string[] = [];
  const rows: any[] = [];

  track.modules.forEach((mod, i) => {
    const name = `NuLife: ${mod.title}`;
    names.push(name);
    rows.push({
      name,
      description: `Completed "${mod.title}" (${track.title})`,
      type: "module_complete",
      icon: "microscope",
      color: "bronze",
      points: 15,
      criteria: { trackId, moduleId: moduleIds[i] },
      isActive: true,
    });
  });

  const gradName = `${track.title} Graduate`;
  names.push(gradName);
  rows.push({
    name: gradName,
    description: `Completed all modules in the ${track.title}`,
    type: "track_complete",
    icon: "graduation-cap",
    color: "gold",
    points: 50,
    criteria: { trackId },
    isActive: true,
  });

  const certName = `Certified ${track.title}`;
  names.push(certName);
  rows.push({
    name: certName,
    description: `Earned the ${track.title} (NuLife Sciences)`,
    type: "certification_earned",
    icon: "award",
    color: "gold",
    points: 75,
    criteria: { trackId },
    isActive: true,
  });

  await db.delete(achievements).where(inArray(achievements.name, names));
  for (const row of rows) {
    await db.insert(achievements).values(row);
  }
}

/**
 * Cross-link the FFPMA LBA Practitioner certification back to the NuLife
 * tracks so members landing on either side understand the relationship.
 * Idempotent: only appends the note once (guarded by a marker substring).
 */
async function crossLinkFfpmaLbaTrack(): Promise<void> {
  const [ffpma] = await db
    .select()
    .from(trainingTracks)
    .where(eq(trainingTracks.slug, FFPMA_LBA_TRACK_SLUG))
    .limit(1);
  if (!ffpma) return;

  const note =
    " " +
    CROSSLINK_MARKER +
    " For the source-tutorial deep dive on blood morphology and Enderlein cyclogeny, see the companion NuLife Sciences Live Blood Analysis and Dry Blood (OST) certifications in this same Live Blood Analysis department.";

  const current = ffpma.description || "";
  if (current.includes(CROSSLINK_MARKER)) return;

  await db
    .update(trainingTracks)
    .set({ description: current + note })
    .where(eq(trainingTracks.id, ffpma.id));
}

export async function seedNuLifeTraining(): Promise<{
  tracks: number;
  modules: number;
  sections: number;
  quizzes: number;
  skipped: number;
}> {
  let tracksProcessed = 0;
  let modulesProcessed = 0;
  let sectionsCreated = 0;
  let quizzesCreated = 0;

  for (const track of tracks) {
    const moduleIds: string[] = [];
    for (const mod of track.modules) {
      const moduleId = await upsertModuleWithContent(mod);
      moduleIds.push(moduleId);
      modulesProcessed++;
      sectionsCreated += mod.sections.length;
      quizzesCreated++;
    }

    const trackId = await upsertTrack(track);
    await rebuildTrackModules(trackId, moduleIds);
    await rebuildTrackAchievements(track, trackId, moduleIds);
    tracksProcessed++;
  }

  await crossLinkFfpmaLbaTrack();

  console.log(
    `[NuLife Seed] Training reconciled: ${tracksProcessed} tracks, ${modulesProcessed} modules, ` +
      `${sectionsCreated} sections, ${quizzesCreated} quizzes (idempotent).`,
  );
  return {
    tracks: tracksProcessed,
    modules: modulesProcessed,
    sections: sectionsCreated,
    quizzes: quizzesCreated,
    skipped: 0,
  };
}
