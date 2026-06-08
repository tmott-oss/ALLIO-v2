import { db } from "../db";
import { sql } from "drizzle-orm";
import { dianeKnowledge } from "@shared/schema";

interface DianeKnowledgeEntry {
  category: "therapy_protocol" | "recipe" | "supplement" | "detox" | "diet_plan" | "healing_modality" | "research" | "case_study";
  title: string;
  summary: string;
  content: string;
  sourceDocument: string;
  tags: string[];
  relatedProducts: string[];
  relatedGenes: string[];
  isActive: boolean;
}

const KETOSIS_ENTRIES: DianeKnowledgeEntry[] = [
  {
    category: "research",
    title: "Ketosis in Humans: Metabolic Pathways & Ketone Bodies",
    summary: "Comprehensive guide to human ketone metabolism — BHB, AcAc, acetone production, hepatic ketogenesis, and cellular energy pathways.",
    content: `KETOSIS IN HUMANS — METABOLIC SCIENCE

WHAT IS KETOSIS:
Ketosis is a metabolic state where the body primarily uses fat-derived ketone bodies for energy instead of glucose. The liver converts fatty acids into three types of ketone bodies through a process called hepatic ketogenesis.

THE THREE KETONE BODIES:
1. Beta-Hydroxybutyrate (BHB) — The most abundant ketone (~78% of circulating ketones). Not technically a ketone (it's a hydroxy acid) but functionally classified as one. BHB is the primary fuel source during ketosis and crosses the blood-brain barrier efficiently.
2. Acetoacetate (AcAc) — The first ketone produced in the liver (~20% of circulating ketones). AcAc can be converted to BHB or spontaneously degrade to acetone. Measured in urine test strips.
3. Acetone — A volatile byproduct (~2%) exhaled through the lungs. Responsible for the characteristic "fruity" or "metallic" breath during ketosis. Measured by breath ketone meters.

METABOLIC PATHWAY:
- Dietary fat and stored body fat → Free fatty acids released via lipolysis
- Fatty acids enter liver mitochondria via the carnitine shuttle (CPT-1 enzyme)
- Beta-oxidation breaks fatty acids into acetyl-CoA units
- When acetyl-CoA exceeds the capacity of the TCA (Krebs) cycle, the liver converts excess to ketone bodies
- Ketone bodies are exported to the blood and used by the brain, heart, muscles, and kidneys
- The brain can derive up to 75% of its energy from ketones (cannot use fatty acids directly)

KETOSIS vs KETOACIDOSIS:
- Nutritional ketosis: BHB levels 0.5-5.0 mmol/L, blood glucose normal, pH normal. This is safe and therapeutic.
- Diabetic ketoacidosis (DKA): BHB levels >10 mmol/L, blood glucose >250 mg/dL, blood pH drops below 7.3. This is a medical emergency primarily affecting Type 1 diabetics.
- The body has robust regulatory mechanisms (insulin) that prevent nutritional ketosis from progressing to DKA in metabolically healthy individuals.

METABOLIC FLEXIBILITY:
The ability to switch between glucose and fat/ketone metabolism is called metabolic flexibility. Modern diets high in processed carbohydrates and frequent eating patterns reduce metabolic flexibility. Periodic ketosis restores this capacity, training the body to efficiently use both fuel sources.`,
    sourceDocument: "Ketone Body Metabolism — Biochemistry Reference",
    tags: ["ketosis", "ketone bodies", "BHB", "acetoacetate", "metabolic pathways", "fat metabolism", "beta-oxidation"],
    relatedProducts: ["MCT Oil", "Exogenous Ketones", "Carnitine", "CoQ10"],
    relatedGenes: ["CPT1A", "HMGCS2", "BDH1", "OXCT1", "ACAT1"],
    isActive: true,
  },
  {
    category: "therapy_protocol",
    title: "Therapeutic Ketosis: Clinical Applications & Healing Protocols",
    summary: "Evidence-based therapeutic applications of ketosis including neurological conditions, cancer support, metabolic syndrome, and inflammation reduction.",
    content: `THERAPEUTIC KETOSIS — CLINICAL APPLICATIONS

NEUROLOGICAL CONDITIONS:
- Epilepsy: Ketogenic diet has been used since the 1920s for drug-resistant epilepsy. The classic ketogenic diet (4:1 fat-to-protein+carb ratio) reduces seizure frequency by 50% in approximately half of patients.
- Alzheimer's Disease: Ketones provide an alternative brain fuel when glucose metabolism is impaired. BHB may reduce amyloid plaque formation and improve mitochondrial function.
- Parkinson's Disease: Preliminary research shows improved motor function scores on ketogenic diet.
- Traumatic Brain Injury: Ketones may reduce neuroinflammation and provide neuroprotective effects post-injury.
- Migraine: Clinical studies show reduced migraine frequency and severity during ketosis.

CANCER SUPPORT (within PMA framework):
- The Warburg Effect: Cancer cells preferentially use glucose via aerobic glycolysis. Ketosis reduces circulating glucose and insulin, potentially limiting fuel for glycolysis-dependent tumors.
- Ketones cannot be efficiently used by many cancer cell types due to mitochondrial dysfunction.
- Ketogenic diet is studied as an adjunct (not replacement) to standard approaches.
- Reduces insulin and IGF-1 levels, which are growth factors for many cancers.

METABOLIC SYNDROME & TYPE 2 DIABETES:
- Ketosis improves insulin sensitivity by reducing glucose and insulin levels
- Reduces fasting blood sugar, HbA1c, and triglycerides
- Increases HDL cholesterol
- Reduces visceral fat preferentially
- May allow reduction in diabetes medications (under practitioner supervision)

INFLAMMATION & AUTOIMMUNITY:
- BHB directly inhibits the NLRP3 inflammasome, reducing inflammatory cytokine production
- Ketosis reduces markers like CRP, IL-6, and TNF-alpha
- Beneficial for autoimmune conditions including rheumatoid arthritis, multiple sclerosis, and inflammatory bowel disease
- The anti-inflammatory mechanism is independent of weight loss

MITOCHONDRIAL HEALTH:
- Ketones produce more ATP per molecule than glucose with less oxidative stress
- Ketosis stimulates mitochondrial biogenesis (creation of new mitochondria)
- BHB acts as an HDAC inhibitor, influencing gene expression for cellular repair
- Enhances NAD+/NADH ratio, supporting cellular energy production and longevity pathways`,
    sourceDocument: "Therapeutic Applications of Ketogenic Diet — Clinical Review",
    tags: ["therapeutic ketosis", "epilepsy", "cancer support", "metabolic syndrome", "inflammation", "neuroprotection", "Warburg effect"],
    relatedProducts: ["MCT Oil", "Exogenous BHB Ketones", "Omega-3 Fatty Acids", "Magnesium", "CoQ10"],
    relatedGenes: ["NLRP3", "SIRT1", "AMPK", "mTOR", "IGF1", "HIF1A", "BDNF"],
    isActive: true,
  },
  {
    category: "diet_plan",
    title: "Fat Adaptation Timeline & Electrolyte Management in Ketosis",
    summary: "Week-by-week guide to becoming fat-adapted, the 'keto flu' phenomenon, and critical electrolyte management during ketogenic transition.",
    content: `FAT ADAPTATION TIMELINE

PHASE 1 — GLYCOGEN DEPLETION (Days 1-3):
- Body depletes liver glycogen stores (about 100g stored as glycogen)
- Each gram of glycogen binds ~3g of water, so initial weight loss is primarily water
- Blood sugar drops, triggering increased glucagon and decreased insulin
- Liver begins ketone production within 24-72 hours of carb restriction (<20-50g/day)
- Common symptoms: fatigue, irritability, brain fog, headache, cravings

PHASE 2 — EARLY KETOSIS (Days 3-7):
- Ketone levels measurable on blood meter (>0.5 mmol/L)
- Brain begins utilizing ketones but isn't fully adapted yet
- Muscle may use ketones inefficiently, leading to temporary performance dips
- "Keto flu" peaks — caused primarily by electrolyte and fluid shifts, not toxicity
- Energy fluctuations common — some periods of clarity, some of fatigue

PHASE 3 — KETO-ADAPTATION (Weeks 2-4):
- Brain becomes increasingly efficient at using ketones
- Muscles shift to primarily using fatty acids directly (sparing ketones for the brain)
- Energy stabilizes, mental clarity improves
- Exercise performance begins recovering
- Appetite naturally decreases as satiety hormones normalize (leptin, ghrelin, CCK)

PHASE 4 — FULL FAT ADAPTATION (Weeks 4-12):
- Complete metabolic adaptation — body efficiently runs on fat/ketones
- Exercise endurance may exceed pre-keto levels for aerobic activities
- Mental clarity is consistently high — many report the clearest thinking of their lives
- Sleep quality often improves
- Inflammation markers measurably decreased

CRITICAL ELECTROLYTE MANAGEMENT:
The #1 reason people feel terrible on a ketogenic diet is inadequate electrolyte intake, not the diet itself.

SODIUM: 3,000-5,000 mg/day minimum (more if exercising)
- Ketosis causes the kidneys to excrete more sodium
- Use high-quality salt: Himalayan pink salt, Celtic sea salt (82+ minerals)
- Add salt to food liberally, drink bone broth, consider salt capsules
- Signs of deficiency: headache, fatigue, dizziness, muscle cramps, nausea

POTASSIUM: 3,500-4,700 mg/day
- Avocados (1,000mg per avocado), spinach, mushrooms, salmon
- Potassium citrate or potassium chloride supplements if needed
- Signs of deficiency: muscle cramps, heart palpitations, weakness, constipation

MAGNESIUM: 400-600 mg/day
- Magnesium glycinate (best absorbed, doesn't cause GI issues)
- Magnesium threonate (crosses blood-brain barrier — best for cognition)
- Food sources: dark chocolate, pumpkin seeds, almonds, spinach
- Signs of deficiency: muscle cramps, insomnia, anxiety, constipation, twitching

MONITORING KETOSIS:
- Blood ketone meter (measures BHB): Most accurate. Optimal range: 0.5-3.0 mmol/L
- Urine strips (measures AcAc): Useful initially but become unreliable as body adapts (excretes fewer ketones)
- Breath meter (measures acetone): Non-invasive, moderate accuracy
- Deep ketosis (>3.0 mmol/L) is not necessary for benefits — 0.5-1.5 mmol/L is the "sweet spot" for most people`,
    sourceDocument: "Ketogenic Adaptation & Electrolyte Guide",
    tags: ["fat adaptation", "keto flu", "electrolytes", "sodium", "potassium", "magnesium", "ketone monitoring", "BHB measurement"],
    relatedProducts: ["Himalayan Pink Salt", "Celtic Sea Salt", "Magnesium Glycinate", "Magnesium Threonate", "Potassium Citrate", "MCT Oil", "Ketone Blood Meter"],
    relatedGenes: ["SLC12A3", "KCNJ1", "ATP1A1", "TRPM6"],
    isActive: true,
  },
  {
    category: "diet_plan",
    title: "Ketogenic Diet: Foods, Macros & Meal Planning",
    summary: "Complete food guide for ketogenic eating — approved foods, foods to avoid, macro ratios, and sample meal plans for therapeutic ketosis.",
    content: `KETOGENIC DIET — FOOD GUIDE & MEAL PLANNING

MACRO RATIOS:
- Standard Ketogenic Diet (SKD): 70-75% fat, 20-25% protein, 5-10% carbs
- Modified Atkins: 65% fat, 30% protein, 5% carbs (less restrictive)
- Therapeutic Keto (epilepsy/cancer): 80-90% fat, 6-10% protein, 2-4% carbs (4:1 ratio)
- For most adults: aim for 20-50g net carbs (total carbs minus fibre) per day

APPROVED FOODS — EAT FREELY:
Healthy Fats: Avocado, coconut oil, MCT oil, olive oil (cold), ghee, grass-fed butter, tallow, lard, macadamia nut oil
Proteins: Grass-fed beef, wild-caught salmon, sardines, pasture-raised eggs, organ meats (liver, heart), bone broth
Low-Carb Vegetables: Leafy greens (spinach, kale, arugula), broccoli, cauliflower, zucchini, asparagus, Brussels sprouts, celery, cucumber
Nuts & Seeds: Macadamia, pecans, walnuts, hemp seeds, chia seeds, flaxseeds (moderate portions)
Dairy (if tolerated): Full-fat cheese, heavy cream, sour cream, cream cheese

APPROVED — IN MODERATION:
Berries: Small portions of raspberries, blackberries, strawberries (highest fibre-to-sugar ratio)
Dark Chocolate: 85%+ cacao, 1-2 squares
Fermented Foods: Sauerkraut, kimchi, full-fat yogurt (unsweetened)

AVOID COMPLETELY:
Sugar: All forms — white sugar, brown sugar, honey, agave, maple syrup, high-fructose corn syrup
Grains: Wheat, rice, oats, corn, barley, quinoa
Starchy Vegetables: Potatoes, sweet potatoes, parsnips, corn
Fruit: Most fruit (except small amounts of berries) — bananas, apples, oranges, grapes
Processed Foods: Anything with seed/vegetable oils (canola, soybean, sunflower, corn oil)
Legumes: Beans, lentils, chickpeas, peanuts

SAMPLE DAY:
Morning: Bulletproof coffee (coffee + MCT oil + grass-fed butter) or 3-egg omelette with spinach, mushrooms, avocado
Midday: Large salad with grilled salmon, olive oil dressing, avocado, cucumber, walnuts
Evening: Grass-fed steak with roasted broccoli and cauliflower mash with butter and garlic
Snack (if needed): Handful of macadamia nuts, celery with almond butter, or bone broth`,
    sourceDocument: "Ketogenic Diet Food Guide — FFPMA Nutrition Reference",
    tags: ["ketogenic diet", "keto foods", "macro ratios", "meal planning", "low carb", "healthy fats", "food guide"],
    relatedProducts: ["MCT Oil", "Grass-Fed Butter", "Coconut Oil", "Bone Broth", "Avocado Oil"],
    relatedGenes: ["PPARG", "ADIPOQ", "LEP", "APOE"],
    isActive: true,
  },
  {
    category: "research",
    title: "Ketosis Contraindications & Safety Considerations",
    summary: "Important safety information for ketogenic diets — who should avoid ketosis, medication interactions, and monitoring requirements.",
    content: `KETOSIS — CONTRAINDICATIONS & SAFETY

ABSOLUTE CONTRAINDICATIONS (Do NOT enter ketosis):
- Carnitine deficiency (primary) — Cannot transport fatty acids into mitochondria
- Carnitine palmitoyltransferase (CPT) deficiency — Genetic enzyme disorder
- Carnitine translocase deficiency — Cannot use fats for energy
- Beta-oxidation defects — Genetic inability to break down fatty acids
- Pyruvate carboxylase deficiency — Metabolic enzyme disorder
- Porphyria — Ketosis may trigger acute attacks
- Pancreatitis (active) — High fat intake contraindicated

RELATIVE CONTRAINDICATIONS (Proceed with practitioner supervision only):
- Type 1 Diabetes — Risk of ketoacidosis; requires careful insulin management
- Pregnancy and Breastfeeding — Potential effects on fetal development; modified approaches may be appropriate
- Gallbladder removal — May need bile salt supplementation and gradual fat increase
- History of eating disorders — Restrictive nature may trigger relapse
- Kidney disease — Protein and electrolyte considerations
- Liver disease (severe) — Impaired ketogenesis capacity

MEDICATION INTERACTIONS:
- Diabetes medications (insulin, sulfonylureas): Risk of hypoglycemia — doses MUST be reduced under practitioner guidance
- Blood pressure medications: Ketosis lowers BP naturally — may cause hypotension if medications aren't adjusted
- Anti-seizure medications: Ketogenic diet may alter medication requirements
- Warfarin/blood thinners: Vitamin K changes from altered vegetable intake may affect INR
- SGLT2 inhibitors (Jardiance, Farxiga): Increased risk of euglycemic DKA when combined with ketosis

MONITORING RECOMMENDATIONS:
- Blood ketone testing 1-2x daily during initial adaptation
- Blood glucose monitoring if diabetic or pre-diabetic
- Lipid panel at baseline and 3-6 months (most people see improvement, but some hyper-responders may see LDL increase)
- Comprehensive metabolic panel every 3-6 months
- Thyroid function: Extended very-low-carb diets may reduce T3 in some individuals — monitor and consider periodic carb refeeds
- Kidney function: Ensure adequate hydration and electrolyte intake`,
    sourceDocument: "Ketogenic Diet Safety & Contraindications — Clinical Reference",
    tags: ["ketosis safety", "contraindications", "medication interactions", "monitoring", "diabetes", "pregnancy"],
    relatedProducts: ["Blood Ketone Meter", "Electrolyte Complex", "Bile Salts", "Digestive Enzymes"],
    relatedGenes: ["CPT1A", "CPT2", "ACADM", "ACADL", "SLC22A5"],
    isActive: true,
  },
  {
    category: "diet_plan",
    title: "Ketogenic Fasting: Combining Keto with Intermittent & Extended Fasting",
    summary: "How ketosis synergizes with fasting protocols — intermittent fasting, extended water fasting, and fat fasting for accelerated fat adaptation and autophagy.",
    content: `KETOGENIC FASTING — SYNERGISTIC PROTOCOLS

WHY KETO + FASTING WORK TOGETHER:
A ketogenic diet primes the body's fat-burning machinery, making fasting significantly easier. Once fat-adapted, the body seamlessly transitions to using stored body fat during fasting periods without the extreme hunger, irritability, and blood sugar crashes experienced by glucose-dependent individuals.

INTERMITTENT FASTING (IF) ON KETO:
- 16:8 Protocol: Fast 16 hours, eat within an 8-hour window. Most popular and sustainable.
- 18:6 Protocol: Fast 18 hours, eat within 6 hours. Deeper autophagy activation.
- 20:4 (Warrior Diet): One main meal with a small snack window. Advanced practitioners.
- OMAD (One Meal A Day): Single large meal daily. Maximum autophagy but requires careful nutrient density.

EXTENDED FASTING ON KETO (24-72+ hours):
- Fat-adapted individuals experience minimal hunger during 24-48 hour fasts
- Autophagy peaks between 24-72 hours — the body's cellular recycling and repair mechanism
- Growth hormone increases 300-500% during extended fasts, preserving muscle
- Insulin drops to baseline, maximizing fat oxidation
- Stem cell regeneration activated after 48-72 hours (Valter Longo's research)
- Always break extended fasts gently: bone broth first, then soft foods, then normal keto meals
- Electrolyte supplementation is CRITICAL during extended fasts (sodium, potassium, magnesium)

FAT FASTING:
- 1,000-1,200 calories daily, 80-90% from fat, for 2-5 days
- Used to break weight loss plateaus or accelerate entry into ketosis
- Foods: macadamia nuts, avocado, cream cheese, coconut oil, fat bombs
- Not a true fast but mimics many fasting benefits while providing calories
- Useful for those who cannot tolerate true fasting (adrenal issues, underweight)

AUTOPHAGY — THE KEY BENEFIT:
Autophagy (from Greek "self-eating") is the body's process of cleaning up damaged cellular components:
- Removes misfolded proteins associated with neurodegenerative disease
- Recycles damaged mitochondria (mitophagy)
- Eliminates intracellular pathogens
- Reduces cancer risk by removing pre-cancerous cells
- Both ketosis and fasting independently stimulate autophagy; combined, the effect is amplified

CONTRAINDICATIONS FOR FASTING:
- Pregnancy and breastfeeding
- Type 1 diabetes (risk of ketoacidosis)
- Active eating disorder history
- Underweight individuals (BMI < 18.5)
- Children and adolescents (growth requirements)
- Those on medications requiring food (discuss with practitioner)`,
    sourceDocument: "Keto-Fasting Synergy — FFPMA Protocol Guide",
    tags: ["fasting", "intermittent fasting", "autophagy", "extended fasting", "fat fasting", "ketosis", "stem cells"],
    relatedProducts: ["Electrolyte Complex", "Bone Broth", "MCT Oil", "Himalayan Salt"],
    relatedGenes: ["SIRT1", "SIRT3", "AMPK", "mTOR", "ATG5", "BECN1", "ULK1"],
    isActive: true,
  },
  {
    category: "recipe",
    title: "Ketogenic Healing Recipes: Fat Bombs, Bone Broth & Therapeutic Beverages",
    summary: "Essential ketogenic recipes for healing — therapeutic fat bombs, mineral-rich bone broth, electrolyte drinks, and anti-inflammatory golden milk.",
    content: `KETOGENIC HEALING RECIPES

CLASSIC BONE BROTH (Gut Healing):
Ingredients: 2-3 lbs grass-fed beef bones (marrow, knuckle, oxtail), 2 tbsp apple cider vinegar, 1 onion quartered, 3 cloves garlic, 2 bay leaves, 1 tbsp Celtic sea salt, filtered water to cover
Method: Place bones in large pot or slow cooker. Add ACV (draws minerals from bones). Add vegetables and seasonings. Cover with water. Simmer 24-48 hours on low. Strain and store.
Nutrition per cup: ~40 calories, 10g protein, 0g carbs. Rich in collagen, glycine, proline, glutamine, calcium, magnesium, phosphorus.
Therapeutic uses: Gut lining repair (L-glutamine), joint support (collagen), immune support, electrolyte replenishment during fasting.

CHOCOLATE AVOCADO FAT BOMBS:
Ingredients: 2 ripe avocados, 1/4 cup coconut oil (melted), 3 tbsp raw cacao powder, 2 tbsp MCT oil, 1 tsp vanilla extract, pinch of Celtic sea salt, stevia or monk fruit to taste
Method: Blend all ingredients until smooth. Pour into silicone molds. Freeze 2 hours. Store in freezer.
Per fat bomb (~12): ~120 cal, 11g fat, 2g net carbs, 1g protein. Good source of potassium, magnesium.

ELECTROLYTE REPLENISHMENT DRINK:
32 oz filtered water, 1/2 tsp Celtic sea salt, 1/4 tsp potassium chloride (No Salt brand), juice of 1 lemon, 1 tbsp MCT oil (optional), stevia to taste
Provides: ~1,200mg sodium, ~700mg potassium, vitamin C. Essential during keto adaptation and fasting.

GOLDEN MILK (Anti-Inflammatory):
1 cup full-fat coconut milk, 1 tsp turmeric powder (or 1 inch fresh), 1/2 tsp cinnamon, 1/4 tsp ginger, pinch black pepper (enhances curcumin absorption 2,000%), 1 tbsp coconut oil or ghee, stevia to taste
Heat gently (do not boil). Drink before bed.
Per serving: ~180 cal, 18g fat, 2g net carbs. Potent anti-inflammatory, supports sleep.

KETO LIVER PATE (Nutrient Dense):
8oz grass-fed chicken or beef liver, 4 tbsp butter, 1 small onion diced, 2 cloves garlic, 1 tsp thyme, salt and pepper
Sauté onion and garlic in butter. Add liver, cook until just done (pink center). Blend with remaining butter. Chill.
Per 2 tbsp: ~90 cal, 6g fat, 0.5g carbs, 8g protein. Richest food source of vitamin A, B12, folate, copper, iron.`,
    sourceDocument: "Ketogenic Healing Recipes — FFPMA Kitchen Guide",
    tags: ["keto recipes", "bone broth", "fat bombs", "electrolytes", "golden milk", "anti-inflammatory", "healing recipes"],
    relatedProducts: ["MCT Oil", "Celtic Sea Salt", "Raw Cacao Powder", "Turmeric", "Coconut Oil"],
    relatedGenes: ["COL1A1", "MMP9", "CYP1A2", "NRF2"],
    isActive: true,
  },
];

const ATKINS_ENTRIES: DianeKnowledgeEntry[] = [
  {
    category: "diet_plan",
    title: "The Atkins Diet: Four Phases Explained",
    summary: "Complete breakdown of the Atkins diet's four phases — Induction, Ongoing Weight Loss, Pre-Maintenance, and Lifetime Maintenance — with carb ladder progression.",
    content: `THE ATKINS DIET — FOUR PHASES

HISTORY:
Dr. Robert Atkins published "Dr. Atkins' Diet Revolution" in 1972, popularizing low-carbohydrate eating. The approach was revolutionary for its time, challenging the low-fat dietary dogma. The "New Atkins" (Atkins 2.0) refined the approach with more vegetable emphasis.

PHASE 1 — INDUCTION (Minimum 2 weeks):
- 20g net carbs per day
- 12-15g of those carbs from foundation vegetables (leafy greens, broccoli, peppers, etc.)
- Unlimited protein: meat, fish, poultry, eggs
- Healthy fats: butter, olive oil, mayo, cheese
- Purpose: Kickstart ketosis and fat burning
- Typical weight loss: 5-15 lbs in first two weeks (includes water weight)
- This phase is most similar to a standard ketogenic diet

PHASE 2 — ONGOING WEIGHT LOSS (OWL):
- Gradually increase net carbs by 5g per week
- Add foods back in this order (the "carb ladder"):
  1. More vegetables and salad
  2. Fresh cheese, nuts, seeds
  3. Berries and other low-glycemic fruits
  4. Legumes (lentils, beans — small portions)
  5. Other fruits
- Find your "Critical Carbohydrate Level for Losing" (CCLL) — the max carbs where you still lose weight
- Most people find their CCLL between 25-50g net carbs/day
- Stay in OWL until within 10 lbs of goal weight

PHASE 3 — PRE-MAINTENANCE:
- Increase carbs by 10g per week
- Add: whole grains, starchier vegetables, more fruit
- Purpose: Find your "Atkins Carbohydrate Equilibrium" (ACE) — the max carbs where you maintain weight
- Slow final weight loss to 0.5-1 lb per week deliberately
- Begin establishing lifetime eating patterns
- Most people's ACE is 40-100g net carbs/day

PHASE 4 — LIFETIME MAINTENANCE:
- Eat at your ACE level permanently
- If weight creeps up, reduce carbs or return to Phase 2 briefly
- Focus on whole, unprocessed foods
- Maintain the habit of reading labels and counting net carbs
- Regular exercise supports higher carb tolerance`,
    sourceDocument: "Dr. Atkins' New Diet Revolution — Robert C. Atkins, M.D.",
    tags: ["Atkins diet", "low carb", "induction", "OWL", "carb ladder", "weight loss", "phases"],
    relatedProducts: ["Low-Carb Protein Bars", "MCT Oil", "Electrolyte Complex"],
    relatedGenes: ["PPARG", "ADIPOQ", "LEP", "FTO", "MC4R"],
    isActive: true,
  },
  {
    category: "research",
    title: "Atkins vs Therapeutic Ketogenic Diet: Key Differences & Considerations",
    summary: "Detailed comparison between the Atkins approach and therapeutic ketosis — protein levels, mTOR concerns, fat ratios, and when each approach is appropriate.",
    content: `ATKINS VS THERAPEUTIC KETO — COMPARISON

CRITICAL DIFFERENCES:

1. PROTEIN LEVELS:
- Atkins: Allows unlimited protein. This is the biggest concern from a therapeutic standpoint.
- Therapeutic Keto: Moderate protein (0.6-1.0 g per pound of lean body mass). Excess protein converts to glucose via gluconeogenesis, potentially kicking one out of ketosis.
- FFPMA Perspective: "Many people mistake ketosis for the Atkins Diet and load up on proteins... We want to consume moderate amounts of protein." (Beyond Fasting Protocol)

2. mTOR CONCERNS:
- mTOR (mechanistic Target of Rapamycin) is a growth signaling pathway
- High protein intake stimulates mTOR, which promotes cell growth — problematic in cancer contexts
- Atkins' unlimited protein approach may chronically activate mTOR
- Therapeutic keto intentionally limits protein to keep mTOR in check
- Leucine (abundant in meat) is the strongest mTOR activator
- For cancer support: protein cycling or periodic protein restriction may be beneficial

3. FAT RATIOS:
- Atkins: ~60-65% fat (lower because protein is higher)
- Therapeutic Keto: 70-90% fat (higher to maintain deep ketosis)
- Quality of fat matters more than quantity: prioritize omega-3s, MCT, olive oil over processed fats

4. FOOD QUALITY:
- Original Atkins: Less emphasis on food quality — processed meats, artificial sweeteners, and "low-carb" processed foods were acceptable
- New Atkins (2.0): Better emphasis on whole foods and vegetables
- FFPMA Therapeutic Approach: Strict emphasis on organic, grass-fed, wild-caught, non-GMO whole foods

WHEN ATKINS APPROACH MAY BE APPROPRIATE:
- Simple weight management without therapeutic goals
- People who find therapeutic keto too restrictive to maintain
- Transition step for someone moving from standard American diet toward healthier eating
- Athletes with higher protein requirements (modified approach)

WHEN THERAPEUTIC KETO IS PREFERRED:
- Cancer support (Warburg effect — limiting glucose AND controlling mTOR)
- Neurological conditions (epilepsy, Alzheimer's, Parkinson's)
- Autoimmune conditions (deeper anti-inflammatory effects)
- Metabolic syndrome reversal
- Any condition where deeper ketosis provides therapeutic benefit

FFPMA RECOMMENDATION:
We generally recommend a whole-foods therapeutic ketogenic approach over classical Atkins, with moderate protein, high-quality fats, and abundant non-starchy vegetables. The Atkins framework (particularly Phase 2 onward) can be useful as a maintenance strategy once therapeutic goals are achieved.`,
    sourceDocument: "Atkins vs Therapeutic Ketosis — FFPMA Comparative Analysis",
    tags: ["Atkins comparison", "therapeutic keto", "mTOR", "protein", "cancer", "metabolic health", "gluconeogenesis"],
    relatedProducts: ["MCT Oil", "Omega-3 Fatty Acids", "Grass-Fed Collagen", "Bone Broth"],
    relatedGenes: ["mTOR", "AMPK", "IGF1", "PIK3CA", "PTEN", "TSC1", "TSC2"],
    isActive: true,
  },
  {
    category: "diet_plan",
    title: "Atkins Carb Ladder: Food Reintroduction Sequence & Troubleshooting",
    summary: "The specific order for reintroducing carbohydrates on Atkins — the carb ladder rungs, how to identify trigger foods, and common troubleshooting strategies.",
    content: `ATKINS CARB LADDER — FOOD REINTRODUCTION

THE CARB LADDER (10 RUNGS):
Foods are reintroduced in a specific order during Phase 2 (OWL), adding one category at a time and monitoring for weight gain, cravings, or symptoms.

Rung 1: Foundation Vegetables (already allowed in Phase 1)
Leafy greens, broccoli, cauliflower, peppers, mushrooms, asparagus, celery

Rung 2: Dairy (soft cheeses, cream)
Cottage cheese, ricotta, full-fat Greek yogurt. Add 1-2 servings, monitor for stalls.
Watch for: Bloating, congestion, skin breakouts (dairy sensitivity)

Rung 3: Nuts and Seeds
Almonds, walnuts, pecans, macadamias, pumpkin seeds, sunflower seeds.
Portion control essential — nuts are calorie-dense and easy to overeat.

Rung 4: Berries
Blueberries, strawberries, raspberries, blackberries (lowest sugar fruits).
Start with 1/4 cup portions, increase gradually.

Rung 5: Alcohol (optional, with caution)
Dry wine, spirits (no mixers). Alcohol pauses fat burning temporarily.
Many find they are more sensitive to alcohol on low-carb diets.

Rung 6: Legumes
Lentils, chickpeas, black beans (small portions — 1/4 to 1/2 cup).
High in both carbs and fibre. May cause digestive issues.

Rung 7: Other Fruits
Melon, peaches, plums, cherries. Higher in sugar than berries.
Add one fruit at a time, monitor weight and cravings.

Rung 8: Starchy Vegetables
Sweet potato, carrots, beets, winter squash, peas.
Small portions only — these are carb-dense.

Rung 9: Whole Grains
Oatmeal, brown rice, quinoa, barley. Many people find they do best avoiding this rung entirely.
If grains trigger cravings or weight gain, eliminate permanently.

Rung 10: (Only if tolerated) — Other foods
Potatoes, pasta (rare), higher-sugar foods. Most low-carb practitioners skip this rung.

TROUBLESHOOTING STALLS:
- If weight loss stops after adding a rung: remove that food for 2 weeks, try again later
- If cravings return: you've likely exceeded your personal carb tolerance — drop back one rung
- If energy drops or brain fog returns: that food may be inflammatory for you
- Track net carbs carefully — the carb ladder only works if total intake stays below your personal CCLL

CRITICAL PRINCIPLE:
Not everyone can climb all 10 rungs. Many people find their optimal long-term diet sits at rung 3-5, permanently avoiding grains and high-starch foods. This is normal and healthy — there is no nutritional requirement for grains in the human diet.`,
    sourceDocument: "Atkins Carb Ladder — Dietary Reintroduction Guide",
    tags: ["Atkins", "carb ladder", "food reintroduction", "OWL", "troubleshooting", "carb tolerance", "trigger foods"],
    relatedProducts: ["Food Journal", "Blood Glucose Monitor", "Ketone Strips"],
    relatedGenes: ["FTO", "MC4R", "TCF7L2", "SLC2A2"],
    isActive: true,
  },
];

const CANDIDA_ENTRIES: DianeKnowledgeEntry[] = [
  {
    category: "research",
    title: "Candida Lifecycle, Biofilm Formation & Pathogenesis",
    summary: "Understanding Candida albicans lifecycle — yeast-to-hyphal transition, biofilm architecture, immune evasion, and why biofilm disruption is essential for treatment.",
    content: `CANDIDA ALBICANS — LIFECYCLE & BIOFILM SCIENCE

THE CANDIDA ORGANISM:
Candida albicans is a dimorphic fungus — it can exist as:
1. YEAST form: Round, budding cells. This is the commensal (harmless) form present in most humans.
2. HYPHAL form: Elongated, filamentous threads that can penetrate tissue. This is the pathogenic (disease-causing) form.
The yeast-to-hyphae transition is triggered by: alkaline pH (paradoxically, in mucosal tissues), body temperature (37°C), serum factors, nutrient deprivation, and immune suppression.

BIOFILM FORMATION — WHY CANDIDA IS SO DIFFICULT TO ELIMINATE:
Biofilms are structured communities of organisms encased in a self-produced matrix of polysaccharides, proteins, and DNA. Candida biofilms are 10-1,000x more resistant to antifungals than free-floating (planktonic) cells.

Biofilm Development Stages:
1. ADHESION (0-2 hours): Yeast cells attach to a surface (gut lining, dentures, catheters)
2. INITIATION (2-8 hours): Cells begin forming microcolonies and secreting matrix
3. MATURATION (8-48 hours): Complex 3D structure with water channels forms. Contains both yeast and hyphal forms. Matrix of beta-glucan, mannans, and extracellular DNA provides protection.
4. DISPERSION: Mature biofilm releases yeast cells to colonize new sites — this is how candida spreads systemically

WHY BIOFILM DISRUPTION IS ESSENTIAL:
- Standard antifungals (fluconazole, nystatin) have poor penetration into mature biofilms
- The biofilm matrix physically shields organisms from immune cells
- Cells within biofilms have altered gene expression making them inherently more resistant
- Without disrupting the biofilm, you're only addressing the free-floating organisms — the "tip of the iceberg"
- This is why many people experience recurring candida despite repeated antifungal courses

NATURAL BIOFILM DISRUPTORS:
- N-Acetyl Cysteine (NAC): Breaks disulfide bonds in biofilm matrix
- Enzymes: Serrapeptase, nattokinase, lumbrokinase dissolve fibrin and protein components
- Lactoferrin: Iron-binding protein that destabilizes biofilm structure
- EDTA: Chelates calcium needed for biofilm structural integrity
- Essential oils: Oregano oil, thyme oil have demonstrated biofilm penetration
- Xylitol: Prevents adhesion of organisms to mucosal surfaces

IMMUNE EVASION STRATEGIES:
- Candida can switch between 7 different forms (phenotypic switching) to evade immune detection
- Biofilm matrix physically blocks phagocytosis by neutrophils and macrophages
- Candida secretes aspartyl proteases that degrade immune signaling molecules
- Can suppress local Th1 immune responses while promoting Th2 (allergic-type) responses
- This immune manipulation is why candida overgrowth often presents with allergies, food sensitivities, and autoimmune-like symptoms`,
    sourceDocument: "Candida Biofilm Pathogenesis — Mycological Research Review",
    tags: ["candida", "biofilm", "hyphae", "immune evasion", "pathogenesis", "biofilm disruption", "antifungal resistance"],
    relatedProducts: ["NAC", "Serrapeptase", "Nattokinase", "Oregano Oil", "Lactoferrin", "Xylitol"],
    relatedGenes: ["FLO11", "HWP1", "ALS3", "SAP2", "CDR1", "MDR1", "ERG11", "BCR1"],
    isActive: true,
  },
  {
    category: "therapy_protocol",
    title: "Candida Die-Off (Herxheimer Reaction): Recognition & Management",
    summary: "Understanding and managing the Herxheimer reaction during candida treatment — symptoms, timeline, detox support, and how to distinguish from treatment failure.",
    content: `CANDIDA DIE-OFF — HERXHEIMER REACTION MANAGEMENT

WHAT IS DIE-OFF:
The Jarisch-Herxheimer reaction (commonly "die-off" or "Herx") occurs when large numbers of candida organisms are killed rapidly, releasing toxins faster than the body can eliminate them. These toxins include:
- Acetaldehyde: A neurotoxin 6x more toxic than ethanol. Candida produces this as a metabolic byproduct.
- Gliotoxin: An immunosuppressive mycotoxin that can damage liver cells
- Arabinose: A sugar that interferes with the Krebs cycle energy production
- Uric acid: Released from dying cell nuclei
- Cell wall fragments (beta-glucans, mannans): Trigger immune inflammatory response

COMMON DIE-OFF SYMPTOMS:
Neurological: Brain fog, headache, fatigue, irritability, anxiety, depression, insomnia
Digestive: Bloating, gas, nausea, diarrhea or constipation, abdominal pain
Skin: Rashes, acne breakouts, itching, hives
Systemic: Muscle/joint aches, fever, chills, flu-like feelings, swollen lymph nodes
Duration: Typically peaks within 3-7 days and subsides within 1-2 weeks

DIE-OFF vs TREATMENT FAILURE — HOW TO TELL THE DIFFERENCE:
- Die-off: Symptoms appear within hours to days of starting antifungals, worsen initially, then gradually improve. You feel worse before feeling better.
- Treatment failure: Symptoms never improve or worsen progressively over weeks without any improvement period.
- Die-off follows a wave pattern: bad days → improvement → another wave (as deeper biofilm layers are reached)

MANAGEMENT STRATEGIES — "LOW AND SLOW":
1. START GRADUALLY: Begin antifungals at low doses and increase slowly over 2-3 weeks
2. LIVER SUPPORT: Milk thistle (silymarin), NAC, glutathione, dandelion root — the liver must process all these toxins
3. BINDERS: Activated charcoal, bentonite clay, chlorella — bind toxins in the gut before absorption. Take 2 hours away from medications and supplements.
4. HYDRATION: Minimum 2-3 liters of clean water daily to flush toxins through kidneys
5. EPSOM SALT BATHS: Magnesium sulfate draws toxins through skin, provides magnesium
6. COFFEE ENEMAS: Support liver detoxification pathways (glutathione conjugation)
7. LYMPHATIC SUPPORT: Dry brushing, rebounding, gentle movement to support lymphatic drainage
8. REDUCE ANTIFUNGAL DOSE: If die-off is severe, cut dose in half for a few days then resume

TIMELINE EXPECTATIONS:
- Mild candida overgrowth: Die-off may last 3-7 days
- Moderate: 1-3 weeks of waves
- Severe/systemic: Multiple waves over 2-3 months as biofilm layers are progressively disrupted
- Patience is essential — rushing the process increases suffering without improving outcomes`,
    sourceDocument: "Herxheimer Reaction Management — Candida Treatment Protocol",
    tags: ["die-off", "Herxheimer", "candida treatment", "acetaldehyde", "detox support", "liver support", "binders"],
    relatedProducts: ["Milk Thistle", "NAC", "Glutathione", "Activated Charcoal", "Bentonite Clay", "Chlorella", "Epsom Salt"],
    relatedGenes: ["CYP1A2", "CYP2D6", "GSTM1", "GSTT1", "NQO1", "UGT1A1"],
    isActive: true,
  },
  {
    category: "therapy_protocol",
    title: "Anti-Candida Diet: Complete Protocol with Phases",
    summary: "The structured anti-candida dietary protocol — three phases from elimination through restoration to maintenance, with specific food lists and timeline.",
    content: `ANTI-CANDIDA DIET — PHASED PROTOCOL

PHASE 1 — STARVE & CLEANSE (Weeks 1-4):
Goal: Remove candida's primary fuel sources and begin killing overgrowth.

ELIMINATE COMPLETELY:
- All sugars (including honey, maple syrup, coconut sugar, agave)
- All grains (wheat, rice, oats, corn, barley — even gluten-free grains initially)
- All fruit (except lemon and lime)
- Dairy (except ghee and butter — casein and lactose feed candida)
- Alcohol (all forms — candida literally produces alcohol in your body)
- Yeast-containing foods (bread, beer, vinegar except apple cider vinegar)
- Mushrooms (fungal cross-reactivity)
- Peanuts and pistachios (high mold contamination)
- Processed and packaged foods
- Coffee (controversial — some protocols allow organic black coffee)

EAT FREELY:
- Non-starchy vegetables: broccoli, cauliflower, kale, spinach, zucchini, asparagus, Brussels sprouts
- Quality proteins: wild fish, organic poultry, grass-fed meat, pastured eggs
- Healthy fats: coconut oil (caprylic acid is antifungal), olive oil, avocado, ghee
- Herbs and spices: garlic (allicin is potent antifungal), ginger, turmeric, oregano, thyme, cinnamon
- Bone broth (gut-healing amino acids)
- Fermented vegetables: sauerkraut, kimchi (introduce slowly — may cause die-off)

ANTI-FUNGAL ROTATION (rotate every 2 weeks to prevent resistance):
Week 1-2: Caprylic acid (from coconut) + garlic
Week 3-4: Oregano oil + grapefruit seed extract
Week 5-6: Pau d'arco + berberine
Week 7-8: Undecylenic acid + olive leaf extract
Rotation prevents candida from developing resistance to any single antifungal.

PHASE 2 — RESTORE & REBUILD (Weeks 5-12):
Goal: Rebuild gut flora and heal intestinal lining.

ADD BACK:
- Probiotics: Multi-strain, high-potency (100+ billion CFU). Key strains: Saccharomyces boulardii (yeast that fights yeast), Lactobacillus rhamnosus, Lactobacillus plantarum
- Prebiotic fibers (gradually): Garlic, onion, leek, chicory root, asparagus — feed beneficial bacteria
- Low-sugar fruits: Green apples, berries (small amounts)
- Some gluten-free grains: Quinoa, buckwheat, millet (if tolerated)
- Gut-healing: L-glutamine (5g 2x daily), slippery elm, marshmallow root, aloe vera

CONTINUE:
- Anti-fungal rotation (may reduce intensity)
- Probiotic supplementation
- Anti-inflammatory diet foundation

PHASE 3 — MAINTAIN & PREVENT RECURRENCE (Ongoing):
Goal: Establish sustainable eating patterns that prevent candida recurrence.

REINTRODUCE CAUTIOUSLY (one food at a time, wait 3 days):
- Dairy (fermented first — kefir, yogurt)
- More fruits (low to moderate glycemic)
- Additional grains
- If any food causes symptoms (bloating, brain fog, fatigue, skin issues), remove it for 3 more months

PERMANENT PRINCIPLES:
- Keep refined sugar very low permanently (candida's primary fuel)
- Include anti-fungal foods daily (garlic, coconut oil, oregano)
- Maintain diverse probiotic intake
- Manage stress (cortisol suppresses immune function)
- Avoid unnecessary antibiotics (the #1 cause of candida overgrowth)`,
    sourceDocument: "Anti-Candida Diet Protocol — thecandidadiet.com & FFPMA Clinical Guide",
    tags: ["candida diet", "antifungal", "elimination diet", "gut restoration", "probiotics", "biofilm", "anti-fungal rotation"],
    relatedProducts: ["Caprylic Acid", "Oregano Oil", "Grapefruit Seed Extract", "Pau d'Arco", "Berberine", "L-Glutamine", "Probiotics", "Saccharomyces Boulardii"],
    relatedGenes: ["FLO11", "ERG11", "CDR1", "CYP51", "TLR2", "TLR4", "CARD9"],
    isActive: true,
  },
  {
    category: "diet_plan",
    title: "Candida & Gut Microbiome: The 5 R's Applied to Fungal Overgrowth",
    summary: "Applying the FFPMA 5 R's to Homeostasis framework specifically to candida treatment — Remove, Replace, Reinoculate, Repair, Rebalance.",
    content: `THE 5 R'S APPLIED TO CANDIDA OVERGROWTH

1. REMOVE:
- Remove sugar, refined carbohydrates, alcohol, and yeast-containing foods
- Remove environmental mold exposure (check home for water damage, HVAC systems)
- Remove unnecessary medications that promote candida: antibiotics, oral contraceptives, proton pump inhibitors, corticosteroids
- Remove heavy metals: Mercury amalgam fillings are associated with candida overgrowth (mercury suppresses immune function)
- Use anti-fungal protocols to kill overgrowth (pharmaceutical and/or natural)
- Address biofilms with enzymatic and chelation support

2. REPLACE:
- Replace digestive factors depleted by candida: stomach acid (betaine HCl if low), digestive enzymes (protease, lipase, amylase), bile salts (if gallbladder compromised)
- Replace nutrients depleted by candida: B vitamins (especially B6 and biotin — candida depletes these), zinc, magnesium, iron (if depleted, but don't supplement iron unless tested — candida needs iron too)
- Replace damaged mucosal lining factors: secretory IgA, mucin

3. REINOCULATE:
- Saccharomyces boulardii: The most important probiotic for candida — it's a beneficial yeast that directly inhibits candida adhesion and hyphal formation
- Lactobacillus species: L. rhamnosus GG, L. plantarum, L. acidophilus — produce lactic acid that inhibits candida
- Bifidobacterium species: B. longum, B. breve — compete for adhesion sites
- Soil-based organisms: Bacillus subtilis, Bacillus coagulans — resilient strains that survive stomach acid
- Prebiotic fibers: Start low and increase gradually (GOS, FOS, inulin, pectin)
- Fermented foods: Sauerkraut, kimchi, coconut kefir, kvass

4. REPAIR:
- L-Glutamine: Primary fuel for enterocytes (intestinal lining cells), 5-10g daily
- Slippery Elm: Demulcent that soothes and coats damaged mucosa
- Marshmallow Root: Anti-inflammatory mucosal protectant
- Zinc Carnosine: Specifically supports gastric and intestinal mucosal healing
- Collagen/Bone Broth: Provides glycine, proline, and glutamine for gut lining repair
- Butyrate: Short-chain fatty acid that is the primary fuel for colonocytes and has anti-inflammatory effects
- Vitamin A: Essential for mucosal immunity and epithelial cell turnover

5. REBALANCE:
- Stress management: Chronic stress elevates cortisol, suppresses sIgA, and creates conditions favorable to candida
- Sleep: 7-9 hours nightly — immune function is critically dependent on sleep quality
- Exercise: Moderate exercise supports immune function; excessive exercise suppresses it
- Mindful eating: Chew thoroughly, eat in a relaxed state to optimize digestion
- Vagal tone: Deep breathing, cold exposure, singing, gargling — all stimulate the vagus nerve which regulates gut motility and immune function
- Address emotional/psychological factors: Candida overgrowth often has a stress/trauma component`,
    sourceDocument: "5 R's for Candida — FFPMA Functional Gut Protocol",
    tags: ["5 R's", "candida", "gut health", "microbiome", "probiotics", "gut repair", "rebalance", "immune support"],
    relatedProducts: ["Saccharomyces Boulardii", "L-Glutamine", "Zinc Carnosine", "Bone Broth", "Slippery Elm", "Betaine HCl", "Digestive Enzymes"],
    relatedGenes: ["TLR2", "TLR4", "NOD2", "CARD9", "IL17A", "DEFB1", "MUC2"],
    isActive: true,
  },
  {
    category: "research",
    title: "Candida & Hormone Disruption: The Estrogen-Fungal Connection",
    summary: "How candida overgrowth disrupts hormonal balance — estrogen dominance, thyroid suppression, adrenal fatigue, and the oral contraceptive connection.",
    content: `CANDIDA & HORMONAL DISRUPTION

THE ESTROGEN-CANDIDA CYCLE:
Candida overgrowth and estrogen dominance create a vicious cycle:
1. Excess estrogen promotes candida growth — candida has estrogen-binding proteins (EBP) that directly bind estrogen, using it as a growth signal
2. Candida overgrowth impairs liver detoxification, reducing estrogen clearance
3. Poor estrogen clearance leads to more estrogen dominance, feeding more candida
4. Oral contraceptives (synthetic estrogen/progesterone) are one of the strongest risk factors for chronic candida

THYROID SUPPRESSION:
- Candida toxins (acetaldehyde, gliotoxin) directly impair thyroid function
- Acetaldehyde blocks T4 to T3 conversion in the liver
- Chronic inflammation from candida elevates reverse T3 (rT3), blocking active thyroid hormone at the receptor
- Many women with "treatment-resistant hypothyroidism" actually have underlying candida
- Addressing candida often improves thyroid labs without changing thyroid medication

ADRENAL IMPACT:
- Chronic candida creates ongoing immune activation, taxing the HPA axis
- Elevated cortisol from chronic infection promotes further candida growth (cortisol suppresses sIgA, the gut's first-line immune defense)
- "Adrenal fatigue" symptoms (exhaustion, salt cravings, afternoon crashes) often accompany chronic candida
- Recovery requires addressing candida AND supporting adrenal function simultaneously

KEY MEDICATIONS THAT PROMOTE CANDIDA:
1. Oral contraceptives (estrogen promotes growth)
2. Antibiotics (destroy protective bacterial flora)
3. Corticosteroids (suppress immune function)
4. Proton pump inhibitors (alter gut pH)
5. Immunosuppressants (reduced immune surveillance)

HORMONAL RECOVERY PROTOCOL:
- Address candida overgrowth first (anti-fungal protocol)
- Support liver detoxification (DIM, calcium d-glucarate, sulforaphane for estrogen metabolism)
- Restore gut flora (critical for estrogen metabolism via the estrobolome)
- Consider bioidentical progesterone to oppose estrogen dominance (under practitioner care)
- Support thyroid with selenium, iodine, and zinc
- Adaptogenic herbs for adrenal recovery: ashwagandha, rhodiola, holy basil`,
    sourceDocument: "Candida & Hormonal Health — Endocrine-Mycological Review",
    tags: ["candida", "estrogen", "hormones", "thyroid", "adrenal", "oral contraceptives", "estrogen dominance"],
    relatedProducts: ["DIM", "Calcium D-Glucarate", "Ashwagandha", "Selenium", "Iodine", "Probiotics"],
    relatedGenes: ["CYP1A1", "CYP1B1", "COMT", "ESR1", "ESR2", "SHBG", "UGT1A1"],
    isActive: true,
  },
  {
    category: "supplement",
    title: "Natural Anti-Fungal Agents: Comprehensive Guide to Candida-Fighting Supplements",
    summary: "Detailed guide to natural anti-fungal supplements — caprylic acid, oregano oil, berberine, pau d'arco, grapefruit seed extract, and undecylenic acid with dosing and rotation strategy.",
    content: `NATURAL ANTI-FUNGAL AGENTS — DETAILED GUIDE

CAPRYLIC ACID (from coconut oil):
Mechanism: Medium-chain fatty acid that penetrates candida cell membranes, causing cell death. Also disrupts biofilm formation.
Dosing: 1,000-2,000mg daily with meals, divided into 2-3 doses
Found in: Coconut oil (8% caprylic acid), MCT oil (concentrated)
Advantage: Well-tolerated, food-based, also supports ketone production

OREGANO OIL (Origanum vulgare):
Active compounds: Carvacrol and thymol — potent anti-fungal and anti-bacterial
Mechanism: Disrupts candida cell membrane, inhibits biofilm formation, penetrates existing biofilms
Dosing: 600-900mg standardized extract daily (containing 60-80% carvacrol), or 2-4 drops of essential oil in a capsule
Caution: Very potent — start low. Can cause significant die-off. Enteric-coated capsules reach lower GI tract.

BERBERINE (from goldenseal, Oregon grape, barberry):
Mechanism: Inhibits candida adherence to mucosal cells, disrupts biofilm, has direct antifungal activity. Also regulates blood sugar (synergy with anti-candida diet).
Dosing: 500mg 2-3x daily before meals
Bonus: Also effective against SIBO, H. pylori, and parasites
Caution: May interact with blood sugar medications. Not for use during pregnancy.

PAU D'ARCO (Tabebuia impetiginosa):
Active compound: Lapachol and beta-lapachone
Mechanism: Inhibits candida enzyme function, preventing reproduction
Traditional use: Amazonian indigenous medicine for fungal infections
Dosing: Tea: 2 tbsp bark simmered 20 min, 2-3 cups daily. Capsule: 500-1,000mg 2-3x daily
Advantage: Gentle, well-tolerated, good for long-term use

GRAPEFRUIT SEED EXTRACT (GSE):
Mechanism: Disrupts candida cell membrane integrity within 15 minutes of contact
Dosing: 10-15 drops in water 2-3x daily, or 250mg capsules
Controversy: Some studies suggest the antimicrobial activity comes from preservatives (benzethonium chloride) rather than grapefruit itself. Use reputable brands with independent testing.

UNDECYLENIC ACID (from castor oil):
Mechanism: 6x more effective than caprylic acid in clinical comparisons. Inhibits candida morphogenesis (prevents yeast-to-hyphae transition).
Dosing: 250-500mg daily
FDA-approved as OTC antifungal (topical form for athlete's foot/ringworm)
Often overlooked but one of the most effective natural antifungals

ROTATION STRATEGY (Essential):
Rotate anti-fungals every 2-3 weeks:
Cycle 1: Caprylic acid + garlic
Cycle 2: Oregano oil + GSE
Cycle 3: Pau d'arco + berberine
Cycle 4: Undecylenic acid + olive leaf extract
Rotation prevents candida from developing resistance (candida is highly adaptable)`,
    sourceDocument: "Natural Anti-Fungal Agents — FFPMA Supplement Reference",
    tags: ["antifungal", "caprylic acid", "oregano oil", "berberine", "pau d'arco", "undecylenic acid", "candida supplements"],
    relatedProducts: ["Caprylic Acid", "Oregano Oil", "Berberine", "Pau d'Arco", "Grapefruit Seed Extract", "Undecylenic Acid", "Olive Leaf Extract"],
    relatedGenes: ["ERG11", "CDR1", "MDR1", "CYP51", "FKS1"],
    isActive: true,
  },
];

const TRACE_MINERAL_ENTRIES: DianeKnowledgeEntry[] = [
  {
    category: "research",
    title: "Dr. Joel Wallach's 90 Essential Nutrients & the Mineral Deficiency Theory of Disease",
    summary: "Dr. Wallach's foundational framework from 'Dead Doctors Don't Lie' — the 90 essential nutrients, mineral deficiency as the root cause of disease, and the importance of supplementation.",
    content: `DR. JOEL WALLACH — 90 ESSENTIAL NUTRIENTS

FOUNDATIONAL PRINCIPLE:
Dr. Joel Wallach, a veterinary pathologist turned naturopathic physician, documented that most chronic diseases in both animals and humans can be linked to nutritional deficiencies — particularly mineral deficiencies. His landmark lecture "Dead Doctors Don't Lie" (1993) outlined this thesis.

THE 90 ESSENTIAL NUTRIENTS:
Dr. Wallach identified 90 nutrients the body cannot manufacture and must obtain from diet or supplementation:
- 60 Minerals (macro and trace)
- 16 Vitamins
- 12 Amino Acids (essential)
- 2-3 Essential Fatty Acids

WHY MINERALS ARE CRITICAL:
"You can have all the vitamins, amino acids, and essential fatty acids in the world, but without minerals they are useless." — Dr. Wallach

Key principles:
1. Vitamins cannot function without minerals as cofactors
2. Enzymes require mineral cofactors to catalyze biochemical reactions
3. Modern agriculture has depleted soils of minerals — crops grown today contain 20-80% fewer minerals than 50 years ago
4. Animals in captivity receive complete mineral supplementation (farmers know this prevents disease) — humans do not
5. Water treatment removes naturally occurring minerals

THE MINERAL DEFICIENCY — DISEASE CONNECTION (per Wallach):
- Calcium deficiency: Osteoporosis, muscle cramps, insomnia, hypertension
- Chromium deficiency: Diabetes, hypoglycemia, metabolic syndrome
- Selenium deficiency: Cancer susceptibility, thyroid dysfunction, immune weakness
- Zinc deficiency: Immune dysfunction, slow wound healing, taste/smell loss
- Copper deficiency: Aneurysms, gray hair, wrinkles, varicose veins
- Magnesium deficiency: Anxiety, insomnia, muscle cramps, heart arrhythmias
- Iodine deficiency: Thyroid dysfunction, fibrocystic conditions, cognitive decline

COLLOIDAL MINERALS:
Wallach advocates plant-derived colloidal minerals (from ancient plant deposits like humic shale) because:
- Plant-processed minerals are negatively charged, improving absorption (98% vs 3-8% for metallic minerals)
- Colloidal particle size (7,000x smaller than red blood cells) allows cellular uptake
- Contains the full spectrum of 60+ minerals in natural ratios
- Prehistoric plant deposits contain minerals no longer available in modern soils

SUPPLEMENTATION PHILOSOPHY:
- Food alone cannot provide adequate minerals in the modern world
- "You cannot get all the nutrition you need from the four food groups" — Wallach
- Supplementation is a necessity, not a luxury
- Quality matters: plant-derived colloidal minerals > chelated minerals > metallic minerals (least bioavailable)`,
    sourceDocument: "Dead Doctors Don't Lie — Dr. Joel Wallach, DVM, ND",
    tags: ["Wallach", "90 essential nutrients", "mineral deficiency", "colloidal minerals", "Dead Doctors Don't Lie", "supplementation"],
    relatedProducts: ["Colloidal Minerals", "Full Mineral Complex", "Youngevity Products", "Plant-Derived Minerals"],
    relatedGenes: ["SLC30A8", "SLC39A4", "ATP7B", "SLC11A2", "TFR2"],
    isActive: true,
  },
  {
    category: "supplement",
    title: "Essential Trace Minerals: Zinc — The Immune & Healing Mineral",
    summary: "Comprehensive guide to zinc — immune function, wound healing, DNA synthesis, taste/smell, prostate health, and deficiency patterns in modern populations.",
    content: `ZINC — THE IMMUNE & HEALING MINERAL

BIOCHEMICAL ROLES:
- Cofactor for 300+ enzymes (more than any other mineral)
- Essential for DNA and RNA synthesis
- Required for protein synthesis and cell division
- Critical for immune function (thymulin, a thymic hormone, requires zinc)
- Necessary for taste and smell (gustin protein is zinc-dependent)
- Structural component of antioxidant enzyme superoxide dismutase (SOD)
- Required for insulin storage and secretion

IMMUNE FUNCTION:
- Zinc deficiency impairs virtually every aspect of immune function
- T-cell development and function requires adequate zinc
- NK (Natural Killer) cell activity is zinc-dependent
- Neutrophil and macrophage function requires zinc
- Zinc lozenges can reduce common cold duration by 33% (Cochrane review)
- COVID-19 research: Zinc ionophores (quercetin, EGCG, hydroxychloroquine) help zinc enter cells where it inhibits viral RNA replication

DEFICIENCY SIGNS:
- White spots on fingernails (leukonychia)
- Frequent infections (>3 colds per year)
- Loss of taste or smell (hypogeusia/hyposmia)
- Slow wound healing
- Acne and skin issues
- Hair loss (alopecia)
- Poor appetite
- Low testosterone/libido (men)
- Growth retardation (children)
- Night blindness

FOOD SOURCES (mg per serving):
- Oysters: 74mg per 3oz (the richest food source by far)
- Beef: 7mg per 3oz
- Pumpkin seeds: 7mg per oz
- Crab: 6.5mg per 3oz
- Cashews: 1.6mg per oz
- Chickpeas: 1.3mg per half cup

SUPPLEMENTATION:
- RDA: 11mg (men), 8mg (women) — many experts consider this too low
- Therapeutic range: 15-50mg daily
- Best forms: Zinc picolinate, zinc bisglycinate, zinc carnosine (for gut healing)
- Avoid: Zinc oxide (poorly absorbed, mainly for topical use)
- CRITICAL: Long-term zinc supplementation (>40mg/day) can deplete copper — always supplement copper at a 15:1 zinc-to-copper ratio
- Take on an empty stomach or with a small protein-containing snack (NOT with grains/legumes — phytates block absorption)`,
    sourceDocument: "Trace Mineral Compendium — Zinc",
    tags: ["zinc", "immune", "trace mineral", "wound healing", "DNA synthesis", "deficiency", "supplementation"],
    relatedProducts: ["Zinc Picolinate", "Zinc Bisglycinate", "Zinc Carnosine", "Copper Balance"],
    relatedGenes: ["SLC39A4", "MT1A", "MT2A", "SLC30A8", "ZIP4"],
    isActive: true,
  },
  {
    category: "supplement",
    title: "Essential Trace Minerals: Selenium — The Thyroid & Cancer-Protective Mineral",
    summary: "Selenium's critical roles in thyroid function, antioxidant defense (glutathione peroxidase), cancer protection, and its importance in heavy metal detoxification.",
    content: `SELENIUM — THE THYROID & CANCER-PROTECTIVE MINERAL

BIOCHEMICAL ROLES:
- Required for glutathione peroxidase (GPx) — the body's master antioxidant enzyme system
- Essential for thyroid hormone conversion (T4 → T3 via deiodinase enzymes)
- Component of thioredoxin reductase (cellular redox balance)
- Selenoproteins are involved in DNA synthesis and repair
- Protects against heavy metal toxicity (forms inert selenium-mercury and selenium-arsenic complexes)
- Supports male fertility (selenoprotein is critical for sperm maturation)

THYROID CONNECTION:
- The thyroid contains more selenium per gram than any other organ
- Three critical selenoenzymes in thyroid:
  1. Type 1 Deiodinase: Converts T4 → T3 (active thyroid hormone) in the liver
  2. Type 2 Deiodinase: Local T4 → T3 conversion in tissues
  3. Glutathione peroxidase: Protects thyroid from hydrogen peroxide damage during hormone synthesis
- Selenium deficiency → impaired T4 to T3 conversion → hypothyroid symptoms despite "normal" TSH
- Hashimoto's thyroiditis: 200mcg selenium daily reduced thyroid antibodies (TPO-Ab) by 21% in clinical trials

CANCER PROTECTION:
- The SELECT trial and other studies show complex relationships with cancer risk
- Selenium supports p53 tumor suppressor gene function
- Adequate selenium status is associated with reduced risk of colorectal, prostate, lung, and bladder cancers
- Mechanism: Enhanced DNA repair, improved immune surveillance, apoptosis induction in damaged cells
- Brazil nuts: 1-2 nuts daily provide therapeutic selenium levels

DEFICIENCY SIGNS:
- Thyroid dysfunction (hypothyroid symptoms with seemingly normal labs)
- Poor immune function
- Muscle weakness (selenoprotein P is critical for muscle)
- Brain fog and cognitive issues
- Male infertility
- Hair loss
- Nail bed changes (white nail beds)
- Keshan disease (cardiomyopathy — endemic in selenium-deficient soils)

FOOD SOURCES (mcg per serving):
- Brazil nuts: 544mcg per oz (1-2 nuts is therapeutic — do NOT overconsume)
- Yellowfin tuna: 92mcg per 3oz
- Sardines: 45mcg per 3oz
- Grass-fed beef: 33mcg per 3oz
- Pasture-raised eggs: 15mcg per egg
- Sunflower seeds: 19mcg per oz

SUPPLEMENTATION:
- RDA: 55mcg (many experts recommend 100-200mcg for therapeutic benefit)
- Upper limit: 400mcg/day (selenosis symptoms above this)
- Best forms: Selenomethionine (best absorbed), selenium glycinate
- Avoid: Sodium selenite (pro-oxidant at higher doses)
- Toxicity signs: Garlic breath, hair loss, nail brittleness, nausea — these reverse upon dose reduction`,
    sourceDocument: "Trace Mineral Compendium — Selenium",
    tags: ["selenium", "thyroid", "glutathione", "cancer protection", "trace mineral", "deiodinase", "Hashimoto's"],
    relatedProducts: ["Selenomethionine", "Selenium Glycinate", "Brazil Nuts", "Thyroid Support Complex"],
    relatedGenes: ["GPX1", "DIO1", "DIO2", "TXNRD1", "SELENOP", "TP53"],
    isActive: true,
  },
  {
    category: "supplement",
    title: "Essential Trace Minerals: Iodine — The Metabolic & Endocrine Mineral",
    summary: "Iodine's essential role in thyroid hormone production, breast health, cognitive development, and the iodine deficiency epidemic in modern populations.",
    content: `IODINE — THE METABOLIC & ENDOCRINE MINERAL

BIOCHEMICAL ROLES:
- Essential building block of thyroid hormones T3 (triiodothyronine) and T4 (thyroxine)
- T4 contains 4 iodine atoms; T3 contains 3
- Required for breast health — breast tissue concentrates iodine second only to the thyroid
- Supports ovarian health and hormone balance
- Potent antimicrobial — used medically as an antiseptic for over 150 years
- Important for fetal brain development (maternal iodine deficiency = leading preventable cause of intellectual disability worldwide)

THE IODINE DEFICIENCY EPIDEMIC:
- An estimated 2 billion people worldwide are iodine deficient
- Iodine was added to table salt in the 1920s (iodized salt) which initially resolved deficiency
- Modern factors recreating deficiency:
  1. Reduced salt intake (health advice to cut sodium)
  2. Use of non-iodized sea salt, Himalayan salt, Celtic salt (contain minimal iodine)
  3. Bromine exposure: Brominated flour, brominated vegetable oil, brominated flame retardants — bromine competes with iodine for receptor sites
  4. Fluoride and chlorine in water also compete with iodine
  5. Soil depletion: Inland and mountainous regions have iodine-poor soils

THE HALIDE COMPETITION:
Iodine, bromine, fluorine, and chlorine are all halides and compete for the same receptors:
- Brominated flour (most commercial bread) displaces iodine from thyroid
- Fluoridated water competes with iodine uptake
- Chlorinated water adds additional halide competition
- Solution: Adequate iodine intake combined with reducing bromine/fluoride/chlorine exposure

DEFICIENCY SIGNS:
- Hypothyroidism (fatigue, weight gain, cold intolerance, dry skin, constipation)
- Goiter (enlarged thyroid)
- Fibrocystic breast disease (breast tenderness, lumps)
- Ovarian cysts
- Cognitive impairment, "brain fog"
- Depression
- In children: Growth retardation, learning difficulties

FOOD SOURCES (mcg per serving):
- Seaweed/kelp: 2,000-10,000+ mcg per sheet (richest natural source)
- Cod: 99mcg per 3oz
- Iodized salt: 76mcg per 1/4 tsp
- Shrimp: 35mcg per 3oz
- Eggs: 24mcg per egg
- Cranberries: 400mcg per 4oz

SUPPLEMENTATION:
- RDA: 150mcg (many integrative practitioners consider this far too low)
- Japanese intake: 1,000-3,000mcg daily (from seaweed) with very low rates of thyroid disease and breast cancer
- Lugol's solution: Contains both iodine (I2) and potassium iodide (KI) — Dr. Brownstein protocol starts at 12.5mg and increases gradually
- IMPORTANT: Those with Hashimoto's should start very low (150-225mcg) and increase gradually under practitioner supervision — rapid iodine loading can temporarily worsen autoimmune thyroid inflammation
- Companion nutrients: Selenium (200mcg), vitamin C, magnesium, and unrefined salt support iodine utilization`,
    sourceDocument: "Trace Mineral Compendium — Iodine & Dr. David Brownstein's Iodine Protocol",
    tags: ["iodine", "thyroid", "breast health", "halides", "bromine", "Lugol's solution", "trace mineral", "deficiency"],
    relatedProducts: ["Lugol's Solution", "Nascent Iodine", "Kelp Tablets", "Selenium", "Thyroid Support"],
    relatedGenes: ["SLC5A5", "TPO", "TG", "DUOX2", "DEHAL1", "NIS"],
    isActive: true,
  },
  {
    category: "supplement",
    title: "Essential Trace Minerals: Chromium, Manganese, Molybdenum & Boron",
    summary: "Four critical but often overlooked trace minerals — chromium for blood sugar, manganese for joints and bones, molybdenum for detox, and boron for hormones and bones.",
    content: `LESSER-KNOWN ESSENTIAL TRACE MINERALS

CHROMIUM — THE BLOOD SUGAR MINERAL:
Roles: Potentiates insulin action via chromodulin (enhances insulin receptor binding). Essential for glucose metabolism, lipid metabolism, and protein metabolism.
Deficiency signs: Insulin resistance, blood sugar swings, sugar cravings, weight gain (especially central obesity), elevated cholesterol, peripheral neuropathy
Food sources: Broccoli (22mcg/cup), grape juice, brewer's yeast, beef, turkey
Supplementation: 200-1,000mcg daily. Best forms: Chromium picolinate (best studied), chromium polynicotinate (GTF chromium). Avoid: Chromium chloride (poorly absorbed)
Key point: Chromium is depleted by refined sugar and processed carbohydrate consumption — the very foods that create the need for more chromium (a vicious cycle)

MANGANESE — THE BONE & JOINT MINERAL:
Roles: Cofactor for SOD2 (mitochondrial antioxidant defense), required for bone formation (activates glycosyltransferases), essential for collagen and cartilage production, involved in gluconeogenesis and neurotransmitter synthesis
Deficiency signs: Weak bones, joint pain/clicking, impaired growth, altered fat/carbohydrate metabolism, skin rash, low fertility
Food sources: Mussels (5.8mg per 3oz), hazelnuts (1.6mg/oz), brown rice, spinach, pineapple, sweet potato, black tea
Supplementation: 2-5mg daily. Excessive intake (>11mg) may cause neurological symptoms similar to Parkinson's disease (manganism)
Key point: Manganese is essential for the production of mucopolysaccharides (glycosaminoglycans) needed for cartilage — deficiency contributes to osteoarthritis and joint deterioration

MOLYBDENUM — THE DETOXIFICATION MINERAL:
Roles: Cofactor for sulfite oxidase (converts toxic sulfite to sulfate), xanthine oxidase (purine metabolism/uric acid production), aldehyde oxidase (detoxifies aldehydes including acetaldehyde from candida and alcohol metabolism)
Deficiency signs: Sulfite sensitivity (headache/flushing from wine, dried fruit, processed foods), high uric acid, acetaldehyde buildup symptoms, rapid heart rate
Food sources: Legumes (lentils, split peas), grains, nuts, organ meats
Supplementation: 75-300mcg daily. Especially important for candida sufferers (helps detoxify acetaldehyde — the neurotoxin produced by candida)
Key point: Molybdenum may be the most underappreciated mineral for candida treatment — by enhancing acetaldehyde breakdown, it directly addresses one of the most problematic candida toxins

BORON — THE HORMONE & BONE MINERAL:
Roles: Modulates vitamin D metabolism (increases 25-hydroxyvitamin D levels), supports estrogen and testosterone metabolism, enhances calcium and magnesium absorption, anti-inflammatory properties
Deficiency signs: Arthritis-like symptoms, bone loss, hormonal imbalances, poor wound healing, impaired cognitive function
Food sources: Raisins, avocado, almonds, prunes, hazelnuts, dried apricots, red grapes
Supplementation: 3-9mg daily. Very safe mineral — therapeutic doses well below toxicity threshold
Key point: Boron has been shown to reduce urinary calcium excretion by 44% and increase 17-beta-estradiol (the most active estrogen) — important for postmenopausal bone health. Also reduces inflammatory markers including CRP and TNF-alpha`,
    sourceDocument: "Trace Mineral Compendium — Chromium, Manganese, Molybdenum, Boron",
    tags: ["chromium", "manganese", "molybdenum", "boron", "blood sugar", "insulin", "bone health", "detoxification", "trace minerals"],
    relatedProducts: ["Chromium Picolinate", "Manganese Chelate", "Molybdenum", "Boron Glycinate", "Full Mineral Complex"],
    relatedGenes: ["SLC30A8", "INSR", "SOD2", "SUOX", "XDH", "AOX1"],
    isActive: true,
  },
  {
    category: "supplement",
    title: "Essential Trace Minerals: Copper, Vanadium & Germanium",
    summary: "Three potent trace minerals — copper for collagen and cardiovascular health, vanadium for insulin mimicry, and germanium for oxygen transport and immune support.",
    content: `ADVANCED TRACE MINERALS — COPPER, VANADIUM & GERMANIUM

COPPER — THE CARDIOVASCULAR & COLLAGEN MINERAL:
Roles: Essential for iron metabolism (ceruloplasmin), collagen/elastin synthesis (lysyl oxidase), energy production (cytochrome c oxidase), neurotransmitter synthesis (dopamine beta-hydroxylase), melanin production, immune function (superoxide dismutase SOD1 & SOD3)
Deficiency signs: Aneurysms and vascular weakness (collagen failure), premature gray hair, wrinkles and skin elasticity loss, varicose veins, anemia unresponsive to iron, osteoporosis, neurological issues
Dr. Wallach connection: Wallach specifically linked copper deficiency to aneurysms — "No animal on a complete nutritional program has ever died of a ruptured aortic aneurysm"
Food sources: Liver (12.4mg per 3oz — richest source), oysters, dark chocolate, cashews, sunflower seeds
Supplementation: 1-3mg daily. CRITICAL: Must be balanced with zinc (zinc:copper ratio of 8:1 to 15:1). Excessive copper without zinc balance can cause oxidative damage.
Wilson's disease: Genetic copper overload condition — copper supplementation is contraindicated.

VANADIUM — THE INSULIN-MIMICKING MINERAL:
Roles: Mimics insulin at the cellular level (activates insulin receptor tyrosine kinase), supports bone and tooth mineralization, involved in thyroid hormone metabolism, may inhibit cholesterol synthesis
Research: Vanadyl sulfate improved insulin sensitivity in Type 2 diabetics in clinical trials. Acts as both an insulin sensitizer and an insulin mimetic.
Deficiency signs: Insulin resistance, elevated blood sugar, elevated cholesterol, poor bone mineralization
Food sources: Mushrooms, shellfish, dill, black pepper, parsley, grain products
Supplementation: 10-50mcg daily from food; supplement form (vanadyl sulfate) typically 25-100mcg. Higher therapeutic doses (5-10mg) used in diabetes research under clinical supervision.
Key point: Vanadium is one of the few substances that can mimic insulin's effect directly — significant for metabolic syndrome and blood sugar management

GERMANIUM (Organic Ge-132) — THE OXYGEN & IMMUNE MINERAL:
Roles: Enhances oxygen utilization at the cellular level (acts as an oxygen catalyst), stimulates interferon production (immune defense), has antioxidant and heavy metal chelation properties, supports NK cell activity
Research: Dr. Kazuhiko Asai's research in Japan demonstrated organic germanium (Ge-132, bis-carboxyethyl germanium sesquioxide) could enhance oxygen delivery to tissues and modulate immune function
Food sources: Garlic, ginseng, shiitake mushrooms, aloe vera, comfrey, chlorella
Supplementation: Only organic germanium (Ge-132) should be supplemented — inorganic germanium (germanium dioxide) is toxic to kidneys. Typical dose: 25-150mg organic Ge-132 daily
Key point: Germanium's oxygen-enhancing properties align with the understanding that cancer and chronic disease thrive in low-oxygen (anaerobic) environments — supporting Otto Warburg's Nobel Prize-winning research on cellular respiration`,
    sourceDocument: "Trace Mineral Compendium — Copper, Vanadium, Germanium",
    tags: ["copper", "vanadium", "germanium", "cardiovascular", "insulin", "oxygen", "trace minerals", "collagen"],
    relatedProducts: ["Copper Bisglycinate", "Vanadyl Sulfate", "Organic Germanium Ge-132", "Full Mineral Complex"],
    relatedGenes: ["ATP7A", "ATP7B", "SOD1", "SOD3", "CP", "INSR", "IRS1"],
    isActive: true,
  },
  {
    category: "research",
    title: "Mineral Absorption: Enhancers, Inhibitors & Optimal Supplementation Strategy",
    summary: "Critical factors that enhance or block mineral absorption — stomach acid, vitamin C, phytates, oxalates, and strategies for maximizing mineral bioavailability.",
    content: `MINERAL ABSORPTION — SCIENCE OF BIOAVAILABILITY

WHY YOU MAY NOT BE ABSORBING YOUR MINERALS:
Even with adequate intake, mineral absorption can be severely impaired by:

ABSORPTION INHIBITORS (reduce absorption):
1. PHYTATES (Phytic Acid): Found in grains, legumes, nuts, seeds. Phytic acid binds minerals (zinc, iron, calcium, magnesium) in the digestive tract, forming insoluble complexes excreted in stool. Solution: Soaking, sprouting, and fermenting grains/legumes dramatically reduces phytate content.
2. OXALATES: Found in spinach, rhubarb, beet greens, almonds, sweet potatoes. Oxalic acid binds calcium, forming calcium oxalate (kidney stone component). Note: Cooking reduces oxalate content by 30-87%.
3. TANNINS: Found in tea, coffee, wine, chocolate. Can reduce iron absorption by up to 60%. Wait 1-2 hours after eating before consuming tannin-containing beverages.
4. LOW STOMACH ACID (Hypochlorhydria): Extremely common, especially over age 50. Stomach acid is REQUIRED to ionize minerals for absorption. Proton pump inhibitors (PPIs like omeprazole) dramatically reduce mineral absorption — long-term PPI use associated with magnesium deficiency, calcium deficiency, and iron deficiency.
5. EXCESS FIBER: While fiber is healthy, excessive fiber binds minerals. Don't take mineral supplements with high-fiber meals.
6. MINERAL-MINERAL COMPETITION: High doses of one mineral can block absorption of another. Key antagonisms: Zinc vs Copper, Calcium vs Iron, Calcium vs Magnesium, Iron vs Zinc

ABSORPTION ENHANCERS (increase absorption):
1. VITAMIN C (Ascorbic Acid): Converts iron from Fe3+ (poorly absorbed) to Fe2+ (well absorbed). Take iron supplements with vitamin C for up to 6x better absorption. Also enhances calcium and chromium absorption.
2. ADEQUATE STOMACH ACID: Betaine HCl supplementation (if low stomach acid is confirmed). Apple cider vinegar (1 tbsp in water before meals) can enhance mineral ionization.
3. VITAMIN D: Essential for calcium absorption. Without adequate vitamin D, only 10-15% of dietary calcium is absorbed. With vitamin D, absorption increases to 30-40%.
4. FERMENTED FOODS: Fermentation reduces phytates and increases mineral bioavailability from plant foods. Sourdough bread has significantly more bioavailable minerals than standard bread.
5. HEALTHY GUT LINING: Damaged intestinal lining (leaky gut) impairs active mineral transport. Gut healing (L-glutamine, zinc carnosine, bone broth) improves absorption.

OPTIMAL SUPPLEMENTATION STRATEGY:
- Take iron and zinc separately (compete for absorption) — iron in morning, zinc at night
- Take calcium and magnesium at different times if possible, or use a 2:1 calcium:magnesium ratio
- Always pair zinc supplementation with copper (15:1 ratio)
- Take fat-soluble vitamins (A, D, E, K) with fats for absorption
- Minerals are generally better absorbed on an empty stomach, but if they cause nausea, take with a small meal
- Chelated minerals (glycinate, bisglycinate, picolinate) are better absorbed than oxide or carbonate forms
- Plant-derived colloidal minerals have highest overall bioavailability (per Dr. Wallach)
- Liquid ionic minerals are well-absorbed and suitable for those with digestive compromise`,
    sourceDocument: "Mineral Absorption & Bioavailability — Nutritional Biochemistry Reference",
    tags: ["mineral absorption", "bioavailability", "phytates", "stomach acid", "vitamin C", "chelated minerals", "supplementation strategy"],
    relatedProducts: ["Chelated Mineral Complex", "Betaine HCl", "Vitamin C", "Colloidal Minerals", "Ionic Minerals"],
    relatedGenes: ["SLC11A2", "SLC40A1", "HFE", "TFR1", "TRPV6", "VDR", "SLC39A4"],
    isActive: true,
  },
  {
    category: "supplement",
    title: "Celtic Sea Salt & Himalayan Salt: The Trace Mineral Powerhouses",
    summary: "Why unrefined salts are essential — 82+ trace minerals in Celtic sea salt, mineral profiles of Himalayan pink salt, and the difference between refined and unrefined salt.",
    content: `UNREFINED SALT — THE OVERLOOKED MINERAL SUPPLEMENT

THE PROBLEM WITH REFINED TABLE SALT:
- Standard table salt is 97.5% sodium chloride + anti-caking agents (aluminum silicate) + added iodine
- All other minerals have been stripped out during industrial processing
- Bleached white for appearance
- Anti-caking agents may contain aluminum — a known neurotoxin
- This highly processed product gives "salt" a bad reputation

FRENCH CELTIC SEA SALT (Sel de Guérande):
- Harvested from Atlantic coastal salt marshes in Brittany, France
- Hand-harvested using traditional methods dating to 800 AD
- Contains 82+ trace minerals in natural ratios
- Gray color comes from the clay-lined salt ponds (rich in minerals)
- Mineral profile includes: sodium, chloride, magnesium, calcium, potassium, iron, zinc, manganese, iodine (small amounts), copper, selenium, and dozens of ultra-trace minerals
- Naturally moist — indicates mineral-rich unrefined salt
- Alkalinizing effect on the body (unlike refined salt which is acidifying)

HIMALAYAN PINK SALT:
- Mined from ancient sea deposits in the Khewra Salt Mine, Pakistan
- 250+ million years old — formed when ancient seas evaporated
- Contains 84 trace minerals — slightly different profile than sea salt
- Pink color from iron oxide content
- Drier than Celtic salt, more coarsely ground
- Electrically structured — may support cellular hydration

HOW MUCH UNREFINED SALT:
- The "reduce salt" advice applies to REFINED salt (which raises blood pressure due to sodium without balancing minerals)
- Unrefined salt with its mineral balance has a different physiological effect
- Athletes and those on ketogenic diets: 1-2 tsp daily (3,000-6,000mg sodium)
- General health: 1/2-1 tsp daily with meals
- Add to water for "sole" (so-lay): Saturated salt water solution — 1 tsp in a glass of water each morning for mineral replenishment

KEY POINT FOR KETOSIS:
Unrefined salt is especially critical during ketosis because:
1. Ketosis causes kidneys to excrete more sodium
2. The electrolyte content (magnesium, potassium, calcium) in unrefined salt helps prevent "keto flu"
3. Adequate sodium intake supports proper cortisol and aldosterone function
4. Mineral-rich salt supports adrenal function during metabolic transition

IODINE NOTE:
Celtic and Himalayan salts contain only small amounts of iodine (unlike iodized table salt). If using unrefined salt exclusively, additional iodine supplementation (kelp, Lugol's solution, or nascent iodine) may be needed, especially for thyroid health.`,
    sourceDocument: "Unrefined Salt & Trace Minerals — FFPMA Nutrition Guide",
    tags: ["Celtic sea salt", "Himalayan salt", "trace minerals", "electrolytes", "sodium", "unrefined salt", "mineral supplement"],
    relatedProducts: ["French Celtic Sea Salt", "Himalayan Pink Salt", "Sole Salt Solution", "Lugol's Solution"],
    relatedGenes: ["SLC12A3", "SCNN1A", "SCNN1B", "AGT", "ACE"],
    isActive: true,
  },
  {
    category: "research",
    title: "Soil Depletion & The Modern Mineral Crisis: Why Food Alone Is Not Enough",
    summary: "How industrial agriculture, soil depletion, and modern food processing have created a widespread mineral deficiency crisis — historical data, mechanisms, and implications.",
    content: `THE MODERN MINERAL CRISIS — SOIL DEPLETION

HISTORICAL CONTEXT:
The 1936 U.S. Senate Document 264 stated: "The alarming fact is that foods — fruits and vegetables and grains — now being raised on millions of acres of land that no longer contain enough of certain needed minerals, are starving us, no matter how much of them we eat."

That was 90 years ago. The situation has only worsened.

MEASURED MINERAL DECLINE IN FOOD:
Studies comparing mineral content of food between 1940 and present show dramatic declines:
- Vegetables have lost an average of: 49% sodium, 16% potassium, 24% magnesium, 46% calcium, 27% iron, 59% copper
- The Kushi Institute analysis of USDA nutrient data (1975-1997) found: Average calcium in 12 fresh vegetables declined 27%, iron dropped 37%, vitamin C declined 30%
- A British study (Journal of Complementary Medicine) comparing 1940 and 1991 data: Potatoes lost 47% of copper, 45% of iron, and 35% of calcium

CAUSES OF SOIL MINERAL DEPLETION:
1. MONOCULTURE FARMING: Growing the same crop repeatedly strips specific minerals without replenishment
2. CHEMICAL FERTILIZERS: NPK (nitrogen-phosphorus-potassium) fertilizers replace only 3 of 60+ needed minerals. Plants grow large but are mineral-depleted ("empty food").
3. LOSS OF COMPOSTING: Traditional farming returned organic matter to soil. Industrial farming does not.
4. HERBICIDES (Glyphosate): Acts as a mineral chelator in soil, binding minerals and making them unavailable to plants. Also kills beneficial soil microorganisms that help plants access minerals.
5. IRRIGATION: Flood irrigation washes water-soluble minerals from topsoil
6. EROSION: Topsoil (where minerals concentrate) is eroding faster than it is formed. It takes 500-1,000 years to form 1 inch of topsoil.

IMPLICATIONS:
- You would need to eat 8 oranges today to get the same vitamin A your grandparents got from one orange
- Spinach in 1948 contained 158mg of iron per 100g. Today it contains approximately 2.7mg.
- Even eating a "perfect" organic whole-foods diet may not provide adequate minerals
- This validates Dr. Wallach's central thesis: supplementation is a necessity, not a luxury

SOLUTIONS:
1. Choose organic, regeneratively farmed produce when possible
2. Grow your own food in mineral-rich, composted soil
3. Supplement with plant-derived colloidal minerals or fulvic/humic acid minerals
4. Use mineral-rich unrefined salt (Celtic, Himalayan)
5. Consume mineral-dense foods: organ meats, bone broth, seaweed, oysters
6. Add trace mineral drops to drinking water (ConcenTrace, Shilajit)
7. Support regenerative agriculture initiatives`,
    sourceDocument: "Soil Depletion & The Mineral Crisis — Agricultural Nutrition Review",
    tags: ["soil depletion", "mineral crisis", "agriculture", "food quality", "glyphosate", "supplementation", "trace minerals", "nutrient decline"],
    relatedProducts: ["Colloidal Minerals", "Fulvic Acid", "Humic Acid", "ConcenTrace Drops", "Shilajit"],
    relatedGenes: ["SLC11A2", "SLC39A4", "DMT1"],
    isActive: true,
  },
  {
    category: "healing_modality",
    title: "Mineral Testing: Hair Tissue Mineral Analysis (HTMA) & Blood Mineral Panels",
    summary: "How to accurately assess mineral status — HTMA vs blood testing, what each reveals, interpreting results, and creating targeted supplementation protocols.",
    content: `MINERAL TESTING — ASSESSMENT METHODS

HAIR TISSUE MINERAL ANALYSIS (HTMA):
What it is: Laboratory analysis of a small hair sample for mineral content and toxic metal levels.
What it measures: 20+ nutritional minerals and 8+ toxic metals accumulated in hair over 2-3 months.

Advantages of HTMA:
- Reflects intracellular mineral levels (what's actually in your cells, not just blood)
- Shows mineral patterns over months (not a single point in time like blood)
- Detects toxic metal accumulation (mercury, lead, arsenic, cadmium, aluminum)
- Reveals mineral ratios (often more important than individual mineral levels)
- Non-invasive, inexpensive ($75-150 typically)

Key Mineral Ratios:
- Ca/Mg ratio: Indicates adrenal and blood sugar balance (normal: ~7:1)
- Na/K ratio: Reflects adrenal function and vitality (normal: ~2.4:1)
- Ca/K ratio: Thyroid efficiency indicator (normal: ~4:1)
- Zn/Cu ratio: Immune function and estrogen metabolism (normal: ~8:1)
- Na/Mg ratio: Adrenal output ratio (elevated = stress response)
- Fe/Cu ratio: Iron metabolism balance

Limitations:
- External contamination possible (hair dyes, medicated shampoos, swimming pools)
- Not suitable for assessing acute mineral changes
- Interpretation requires trained practitioner (patterns matter more than individual values)
- Some labs have inconsistent methodology — use established labs (Trace Elements Inc., Analytical Research Labs)

BLOOD MINERAL TESTING:
Serum minerals (standard blood test):
- Shows extracellular/transport levels only
- The body prioritizes blood mineral levels — deficiency may exist in tissues while blood appears normal
- Example: Only 1% of body's magnesium is in blood serum. You can be severely magnesium-deficient with "normal" serum magnesium.

Better blood tests:
- RBC Magnesium: Red blood cell magnesium reflects intracellular levels — much more accurate than serum
- Zinc: Plasma zinc is reasonable but fasting sample required
- Selenium: Serum selenium is reliable
- Ferritin: Best iron status marker (but elevated by inflammation — check CRP simultaneously)
- Copper/Ceruloplasmin: Both needed to assess copper status properly
- Iodine: 24-hour urine iodine loading test is most accurate

FUNCTIONAL TESTING APPROACH:
Best practice is to use HTMA + targeted blood markers together:
1. HTMA: Baseline mineral status, toxic metals, mineral ratios
2. Blood: RBC magnesium, ferritin, zinc, selenium, copper/ceruloplasmin, iodine loading test
3. Symptoms: Clinical signs of deficiency (white nail spots = zinc, muscle cramps = magnesium, etc.)
4. Diet analysis: Review food diary for mineral-rich vs mineral-depleted foods
5. Create personalized supplementation protocol based on all four data points`,
    sourceDocument: "Mineral Assessment Methods — HTMA & Functional Testing Guide",
    tags: ["HTMA", "mineral testing", "hair analysis", "blood testing", "mineral ratios", "toxic metals", "supplementation protocol"],
    relatedProducts: ["HTMA Test Kit", "RBC Magnesium Test", "Full Mineral Panel", "Trace Elements Analysis"],
    relatedGenes: ["MT1A", "MT2A", "SLC11A2", "ATP7B", "HFE"],
    isActive: true,
  },
];

const ALL_ENTRIES: DianeKnowledgeEntry[] = [
  ...KETOSIS_ENTRIES,
  ...ATKINS_ENTRIES,
  ...CANDIDA_ENTRIES,
  ...TRACE_MINERAL_ENTRIES,
];

export async function seedDianeNutritionKnowledge(): Promise<{ created: number; skipped: number }> {
  let created = 0;
  let skipped = 0;

  console.log("[Diane Nutrition Seed] Starting nutrition knowledge enhancement...");
  console.log(`[Diane Nutrition Seed] ${KETOSIS_ENTRIES.length} ketosis, ${ATKINS_ENTRIES.length} Atkins, ${CANDIDA_ENTRIES.length} candida, ${TRACE_MINERAL_ENTRIES.length} trace mineral entries`);

  for (const entry of ALL_ENTRIES) {
    const existing = await db.select({ id: dianeKnowledge.id })
      .from(dianeKnowledge)
      .where(sql`title = ${entry.title}`)
      .limit(1);

    if (existing.length > 0) {
      skipped++;
      continue;
    }

    await db.insert(dianeKnowledge).values(entry);
    created++;
  }

  console.log(`[Diane Nutrition Seed] Complete: ${created} created, ${skipped} skipped (already exist)`);
  return { created, skipped };
}
