export interface KnowledgeBaseEntry {
  id: string;
  category: string;
  title: string;
  content: string;
  tags: string[];
  source: string;
  importance: "critical" | "high" | "medium" | "reference";
}

export interface KnowledgeBaseCategory {
  id: string;
  name: string;
  description: string;
  sortOrder: number;
}

export const PULSEDTECH_KB_CATEGORIES: KnowledgeBaseCategory[] = [
  {
    id: "platform-position",
    name: "Platform Position & Device Policy",
    description: "Official FFPMA position on frequency therapy devices and PulsedTech partnership. Critical compliance information.",
    sortOrder: 0,
  },
  {
    id: "modern-plasma-science",
    name: "Modern Plasma Science & Engineering",
    description: "PulsedTech's advancement beyond legacy RF approaches — pulsed plasma physics, noble gas ionization, and precision engineering.",
    sortOrder: 1,
  },
  {
    id: "foundational-science",
    name: "Foundational Science (Historical)",
    description: "Historical research from Rife, Crane, Holman & Dorneanu establishing the scientific basis for frequency-based therapies. Reference material — not device specifications.",
    sortOrder: 2,
  },
  {
    id: "frequency-principles",
    name: "Frequency & Resonance Principles",
    description: "Core scientific principles of resonant frequencies, mortal oscillatory rates, harmonics, and biological effects of electromagnetic fields.",
    sortOrder: 3,
  },
  {
    id: "biological-mechanisms",
    name: "Biological Mechanisms",
    description: "How pulsed plasma frequencies interact with biological systems — cellular resonance, pathogen devitalization, bioelectric conduction, and tissue response.",
    sortOrder: 4,
  },
  {
    id: "polarity-bioelectrics",
    name: "Polarity & Bioelectric Therapy",
    description: "Magnetic polarity, Earth resonance (Schumann), bioelectric fields, and their therapeutic applications as explored by PulsedTech.",
    sortOrder: 5,
  },
  {
    id: "clinical-protocols",
    name: "Clinical Application & Protocols",
    description: "Practical application guidance for PulsedTech P3V4 plasma sessions, safety protocols, and session management.",
    sortOrder: 6,
  },
  {
    id: "vitaset-schumann",
    name: "VitaSet & Schumann Resonance",
    description: "PulsedTech VitaSet Generator — restoring access to Earth's natural electromagnetic heartbeat for health optimization.",
    sortOrder: 7,
  },
  {
    id: "suppression-history",
    name: "Suppression History & Medical Freedom",
    description: "Historical context of frequency therapy suppression, allopathic medicine's business model, and the importance of PMA constitutional protections.",
    sortOrder: 8,
  },
  {
    id: "age-regression",
    name: "Rapid Age Regression (RAG) Protocol",
    description: "PulsedTech's cutting-edge RAG Protocol research — telomerase activation, biological age reversal, and longevity science.",
    sortOrder: 9,
  },
  {
    id: "buying-guide",
    name: "Device Selection & Buying Guide",
    description: "Critical considerations when evaluating frequency and plasma instruments. Why PulsedTech's engineering surpasses legacy approaches.",
    sortOrder: 10,
  },
];

export const PULSEDTECH_KNOWLEDGE_BASE: KnowledgeBaseEntry[] = [
  // ═══════════════════════════════════════════════════════════════
  // PLATFORM POSITION & DEVICE POLICY (CRITICAL)
  // ═══════════════════════════════════════════════════════════════
  {
    id: "pt-policy-001",
    category: "platform-position",
    title: "FFPMA Official Device Policy — PulsedTech Plasma Only",
    content: `The Forgotten Formula PMA exclusively partners with PulsedTech Research (pulsedtechresearch.com) for all frequency therapy devices and protocols.

APPROVED DEVICES:
• PulsedTech P3V4 Pulsed Plasma Generator — Noble gas (Argon/Helium) plasma tube technology
• PulsedTech VitaSet Generator (VSG) — Schumann resonance restoration device

NOT ENDORSED / NOT SUPPORTED:
• Spooky2 or any "Rife machine" clones
• Contact-electrode frequency generators
• RF-based frequency devices attempting to replicate 1930s–1970s technology
• Any device marketed as a "Rife machine" that is not manufactured by PulsedTech Research

REASONING:
The original Rife/Crane research from the 1930s–1970s established foundational principles of resonant frequency interaction with biological systems. However, most modern "Rife machines" simply attempt to duplicate 50+ year old technology rather than understanding the underlying science and advancing it. PulsedTech Research, led by Jimmie Holman and Paul Dorneanu — who personally hold the original Rife/Crane archives — have built upon those foundational principles using modern plasma physics, precision engineering, and decades of continued research. Their devices represent the evolution of frequency therapy, not a copy of the past.

Any practitioner or member referencing frequency therapy within the FFPMA ecosystem must use PulsedTech devices exclusively.`,
    tags: ["policy", "compliance", "devices", "pulsedtech", "critical"],
    source: "FFPMA Platform Policy",
    importance: "critical",
  },
  {
    id: "pt-policy-002",
    category: "platform-position",
    title: "Why PulsedTech — Not Legacy Rife Clones",
    content: `PulsedTech Research is not another company making "Rife machines." They are the custodians of the original research archives and the only team that has genuinely advanced the science.

KEY DISTINCTIONS:

1. ARCHIVE CUSTODIANS: Jimmie Holman and Paul Dorneanu personally hold the private archives of Royal Raymond Rife and John Crane's original research. They didn't read about it — they studied the source material and built forward from it.

2. BEYOND RF: Legacy "Rife machines" use radio frequency (RF) approaches from the 1930s-70s. PulsedTech recognized the limitations of RF and moved to modern pulsed plasma technology using noble gas ionization — a fundamentally different and superior energy delivery mechanism.

3. PRECISION ENGINEERING: The P3V4 is engineered with modern components, precision frequency control, and safety systems that didn't exist when the original research was conducted. It's not a vintage replica — it's a modern instrument built on proven principles.

4. CONTINUED RESEARCH: PulsedTech continues active research including the Rapid Age Regression (RAG) Protocol, VitaSet Schumann resonance technology, molecular signature studies, and electro-pollution countermeasures. The "Rife machine" market stopped innovating decades ago.

5. TESLA PHYSICS INTEGRATION: PulsedTech's engineering integrates Tesla's electromagnetic principles rather than simply copying Rife's RF approach. This represents a fundamental advancement in how energy is delivered to biological systems.

When members or practitioners ask about frequency therapy, the answer is always PulsedTech — never Spooky2, never generic "Rife machines," never contact-electrode devices.`,
    tags: ["pulsedtech", "differentiation", "policy", "engineering"],
    source: "FFPMA Platform Policy / PulsedTech Research",
    importance: "critical",
  },

  // ═══════════════════════════════════════════════════════════════
  // MODERN PLASMA SCIENCE & ENGINEERING
  // ═══════════════════════════════════════════════════════════════
  {
    id: "pt-plasma-001",
    category: "modern-plasma-science",
    title: "P3V4 Pulsed Plasma Technology Overview",
    content: `The PulsedTech P3V4 is a precision pulsed plasma generator that represents the modern evolution of frequency-based therapy technology.

TECHNOLOGY:
• Noble gas plasma tube (Argon/Helium) — generates ionized plasma field
• Pulsed electromagnetic delivery — not continuous RF transmission
• Frequency range: 1 Hz to 10 MHz with precision digital control
• Waveform options: Square, Sine, Triangle, Sawtooth
• Audio output interface for computer-controlled frequency sequencing

HOW IT WORKS:
The P3V4 ionizes noble gases (argon and helium) within a sealed tube, creating a plasma field. When pulsed at specific frequencies, this plasma generates electromagnetic emissions that interact with biological systems through resonance principles. Unlike contact-electrode devices that pass current through the body, the plasma tube radiates energy into the surrounding field — a non-contact, non-invasive approach.

The plasma delivery mechanism is fundamentally different from RF "Rife machines":
• Plasma creates a broad-spectrum electromagnetic emission modulated by the driving frequency
• Noble gas ionization produces unique spectral characteristics not achievable with simple RF
• Non-contact delivery eliminates skin impedance variables that plague contact devices
• The plasma field interacts with the body's bioelectric systems through field resonance rather than direct current

MANUFACTURER: PulsedTech Research — pulsedtechresearch.com
FOUNDERS: Jimmie Holman & Paul Dorneanu`,
    tags: ["P3V4", "plasma", "technology", "device", "specifications"],
    source: "PulsedTech Research / Device Specifications",
    importance: "high",
  },
  {
    id: "pt-plasma-002",
    category: "modern-plasma-science",
    title: "From RF to Plasma — Why PulsedTech Moved Beyond Radio Frequency",
    content: `PulsedTech's engineers made a deliberate decision to move away from radio frequency (RF) technology and toward modern Tesla-inspired plasma physics. This wasn't a minor tweak — it was a fundamental paradigm shift.

WHY RF IS LIMITED:
• Traditional RF devices generate a single-frequency carrier signal — a narrow-band approach
• RF requires either direct contact (electrodes) or antenna-based transmission — both have significant energy delivery limitations
• Contact electrodes introduce skin impedance, moisture variables, and inconsistent energy distribution
• Antenna-based RF disperses rapidly with distance following inverse-square law
• RF devices are essentially trying to replicate 1930s technology with modern components — same approach, slightly better parts

WHY PLASMA IS SUPERIOR:
• Noble gas plasma generates a complex electromagnetic emission spectrum when pulsed
• The plasma field is inherently broad-spectrum while being modulated at the target frequency
• Non-contact delivery through field effects eliminates body impedance variables
• Plasma tubes produce consistent, reproducible energy fields
• The ionized gas creates photonic emissions across multiple wavelengths simultaneously
• Field coherence is maintained at therapeutic distances (12-18 inches)

THE TESLA CONNECTION:
PulsedTech's approach draws from Tesla's work on energy transmission through electromagnetic fields rather than through wires. Tesla demonstrated that energy could be efficiently transmitted through space using resonant systems — PulsedTech applies this principle to biological frequency therapy. This is why they refer to their approach as "modern Tesla physics" rather than "Rife technology."`,
    tags: ["plasma", "RF", "Tesla", "engineering", "advancement"],
    source: "PulsedTech Research — Why Engineers Ditched RF for Modern Tesla Physics",
    importance: "high",
  },
  {
    id: "pt-plasma-003",
    category: "modern-plasma-science",
    title: "Noble Gas Plasma — Argon and Helium Properties",
    content: `The P3V4 uses a sealed tube containing noble gases (primarily Argon and Helium) as the plasma medium. The choice of noble gases is deliberate and scientifically significant.

ARGON:
• Atomic number 18, electron configuration produces characteristic blue-violet plasma glow
• Ionization energy: 15.76 eV — accessible with moderate driving voltages
• Produces emission lines across visible and UV spectrum when ionized
• Stable, non-reactive — maintains consistent plasma characteristics over time
• Most abundant noble gas in Earth's atmosphere (0.93%)

HELIUM:
• Atomic number 2, lightest noble gas
• Ionization energy: 24.59 eV — higher than argon, producing different spectral characteristics
• Penetrating emission properties due to short wavelength photon production
• Extremely stable — no chemical reactions under any conditions
• Mixed with argon to create optimal plasma emission profile

WHY NOBLE GASES:
• Chemically inert — no toxic byproducts, no degradation over time
• Predictable, reproducible ionization characteristics
• Well-understood spectral emission profiles
• Stable plasma formation across wide range of driving parameters
• No consumption — the gas is recycled within the sealed tube indefinitely
• Produces both visible light and non-visible electromagnetic emissions when ionized

The combination of argon and helium in the P3V4 tube creates a plasma with emission characteristics optimized for biological interaction — a design choice informed by decades of PulsedTech's continued research into the original Rife/Crane archives and modern plasma physics.`,
    tags: ["noble-gas", "argon", "helium", "plasma", "physics"],
    source: "PulsedTech Research / Device Engineering",
    importance: "high",
  },

  // ═══════════════════════════════════════════════════════════════
  // FOUNDATIONAL SCIENCE (HISTORICAL)
  // ═══════════════════════════════════════════════════════════════
  {
    id: "pt-history-001",
    category: "foundational-science",
    title: "Royal Raymond Rife — Original Research (Historical Foundation)",
    content: `Royal Raymond Rife (1888-1971) was an American inventor and researcher whose work in the 1920s-1930s established the foundational science for frequency-based therapy.

KEY CONTRIBUTIONS (as documented in the Rife/Crane archives held by PulsedTech):

1. UNIVERSAL MICROSCOPE: Rife built optical microscopes capable of magnification levels that allowed observation of living microorganisms too small for conventional microscopes. This enabled him to observe the effects of specific frequencies on pathogens in real-time.

2. MORTAL OSCILLATORY RATE (MOR): Rife discovered that every microorganism has a specific frequency at which it is devitalized — its "mortal oscillatory rate." This is the foundational principle behind all frequency therapy: specific resonant frequencies can selectively target specific organisms.

3. FREQUENCY-PATHOGEN SPECIFICITY: Through thousands of experiments, Rife documented specific frequencies that devitalized specific pathogens. He demonstrated that the effect was frequency-specific — only the correct frequency affected the target organism, leaving surrounding tissue unharmed.

4. CLINICAL VALIDATION: In 1934, a clinical trial supervised by Dr. Milbank Johnson at the Scripps Ranch Clinic demonstrated the approach on cancer patients. Multiple physicians documented the results.

5. ELECTRON THERAPY: Rife and later John Crane developed the concept of "Electron Therapy" — using electronic means to deliver precise frequencies for therapeutic effect.

IMPORTANT CONTEXT: This research is 90+ years old. It established WHY frequency therapy works (resonance, MOR, frequency specificity). PulsedTech has taken these principles and built modern technology that actually advances the science rather than copying the old hardware.`,
    tags: ["Rife", "history", "MOR", "foundational", "microscope"],
    source: "Rife Manual — Electron Therapy (Rife, Crane, Holman & Dorneanu, 2009)",
    importance: "medium",
  },
  {
    id: "pt-history-002",
    category: "foundational-science",
    title: "John Crane — Continuation and Documentation",
    content: `John F. Crane worked directly with Royal Rife and continued the research after the closure of the Rife Research Laboratory. His contributions are primarily in documentation, systematization, and practical application of Rife's discoveries.

KEY CONTRIBUTIONS:
• Compiled and organized Rife's research into the "Rife Manual — Electron Therapy" (1978)
• Documented Mortal Oscillatory Rates for numerous pathogens
• Developed practical treatment protocols based on Rife's frequency research
• Created the "Polarity Research Manual" connecting frequency therapy with polarity/magnetic therapy
• Attempted to make frequency therapy accessible through organized documentation

THE CRANE ARCHIVES:
The documentation Crane compiled — running to hundreds of pages — represents the most comprehensive record of the original Rife research. These archives are now held by Jimmie Holman and Paul Dorneanu of PulsedTech Research, who obtained them directly. This is significant: PulsedTech didn't learn about this technology from books or the internet. They hold the primary source documents.

HISTORICAL NOTE: Crane faced legal persecution for his work in frequency therapy, including trial and conviction. The case (No. 76-5619) is documented in the archives with affidavits and supporting evidence. This suppression history is relevant to understanding why PMA protections are essential for this type of practice.`,
    tags: ["Crane", "history", "archives", "documentation"],
    source: "Rife Manual — Electron Therapy (Rife, Crane, Holman & Dorneanu, 2009)",
    importance: "medium",
  },
  {
    id: "pt-history-003",
    category: "foundational-science",
    title: "Holman & Dorneanu — Bridge from Historical to Modern",
    content: `Jimmie Holman and Paul Dorneanu are the founders of PulsedTech Research and the custodians of the original Rife/Crane archives. They represent the bridge between historical frequency research and modern plasma technology.

THEIR UNIQUE POSITION:
• Personal holders of the Rife/Crane private archives — primary source access
• Decades of personal research, experimentation, and engineering development
• Published numerous papers and presentations extending the original research
• Developed the P3V4 Pulsed Plasma Generator — the modern evolution
• Developed the VitaSet Generator (VSG) — Schumann resonance technology
• Active researchers in Rapid Age Regression (RAG) Protocol
• Published work on molecular signatures, electro-pollution, and biological effects of EM radiation

PUBLISHED WORKS (available in PulsedTech Knowledge Base):
• "10 Buying Considerations for Resonant Frequency & Precision Pulsed Plasma Instruments"
• "Electro-Pollution & Earth Resonance"
• "Hypocrisy of Allopathy: When the Healing Art Became the Business of Medicine"
• "IMMORTAL - RAG Protocol" (2025, in development)
• "Molecular Signature" research
• "RF and EM Effect Resource Documents" (1043 pages)
• "Anatomy & Inspiration for Design"
• "VitaSet Generator - Restoring Access to the Heartbeat of the Earth"

WHY THIS MATTERS: Holman & Dorneanu didn't just read about Rife's work — they inherited the archives, studied the source material, understood the principles, and built forward. Every other "Rife machine" manufacturer is working from secondhand information at best. PulsedTech is working from the original source.`,
    tags: ["Holman", "Dorneanu", "PulsedTech", "founders", "archives"],
    source: "PulsedTech Research / Archive Documentation",
    importance: "high",
  },

  // ═══════════════════════════════════════════════════════════════
  // FREQUENCY & RESONANCE PRINCIPLES
  // ═══════════════════════════════════════════════════════════════
  {
    id: "pt-freq-001",
    category: "frequency-principles",
    title: "Mortal Oscillatory Rate (MOR) — Core Principle",
    content: `The Mortal Oscillatory Rate (MOR) is the foundational concept of frequency therapy, discovered and documented by Royal Raymond Rife.

DEFINITION: Every microorganism (virus, bacterium, fungus, parasite) has a specific electromagnetic frequency at which it is structurally disrupted and devitalized. This frequency is its Mortal Oscillatory Rate.

MECHANISM:
• All matter vibrates at characteristic frequencies determined by its molecular structure
• When an external frequency matches the natural resonant frequency of a microorganism, energy transfer is maximized
• At sufficient amplitude, this resonant energy transfer causes structural disruption of the organism
• The effect is analogous to an opera singer shattering a glass at its resonant frequency
• The key insight: the MOR is specific to the target organism and does not affect surrounding healthy tissue, which has different resonant characteristics

HARMONICS:
• The fundamental MOR frequency has harmonics (integer multiples) that can also be effective
• First harmonic = 2x fundamental, second harmonic = 3x fundamental, etc.
• Harmonics may be used when the fundamental frequency is impractical to generate
• Sub-harmonics (frequency divisions) may also interact through resonance coupling

PRACTICAL APPLICATION IN P3V4:
The P3V4 plasma generator delivers MOR frequencies through ionized noble gas emissions. The plasma field creates a complex electromagnetic environment that efficiently transfers resonant energy to target organisms. This is more effective than simple RF delivery because plasma produces broad-spectrum emissions modulated at the target frequency — hitting the fundamental and harmonics simultaneously.`,
    tags: ["MOR", "resonance", "frequency", "devitalization", "principle"],
    source: "Rife Manual / PulsedTech Research",
    importance: "high",
  },
  {
    id: "pt-freq-002",
    category: "frequency-principles",
    title: "Harmonic Relationships and Frequency Octaves",
    content: `Understanding harmonic relationships is essential to frequency therapy. The original Rife research documented extensive harmonic analysis.

FUNDAMENTAL PRINCIPLES:
• A fundamental frequency F has overtones at 2F, 3F, 4F, etc.
• Musical analogy: 264 Hz (middle C) has overtones at 528 Hz (1st overtone), 792 Hz (2nd overtone)
• In biological systems, harmonic relationships extend across many octaves
• The relationship between sound, color, and electromagnetic frequency follows harmonic principles

FREQUENCY OCTAVES IN THERAPY:
• Frequencies double with each octave (like musical notes)
• A frequency and its octaves share resonant properties through harmonic coupling
• This allows practitioners to work with manageable frequencies that harmonically relate to target MORs
• The P3V4 can operate across a wide frequency range (1 Hz to 10 MHz), covering many octaves

WAVEFORM AND HARMONICS:
• Square waves are rich in odd harmonics (3rd, 5th, 7th, etc.) — delivering multiple frequency components simultaneously
• Sine waves are pure single frequencies — precise targeting
• Triangle waves contain odd harmonics at decreasing amplitude
• Sawtooth waves contain all harmonics — broadest spectral content
• The P3V4's multiple waveform options allow practitioners to choose the harmonic content appropriate for each protocol

The original Rife/Crane research documented connections between sound frequencies, color frequencies, and therapeutic electromagnetic frequencies through harmonic relationships. PulsedTech's modern protocols are built on this understanding.`,
    tags: ["harmonics", "frequency", "octaves", "waveform", "principles"],
    source: "Rife Manual — Electron Therapy / PulsedTech Research",
    importance: "medium",
  },
  {
    id: "pt-freq-003",
    category: "frequency-principles",
    title: "Resonance — Why Frequency Specificity Works",
    content: `Resonance is the physical principle that makes frequency therapy possible. It explains why specific frequencies affect specific targets.

RESONANCE IN PHYSICS:
• Every physical structure has natural frequencies of vibration determined by its mass, stiffness, and geometry
• When an external force is applied at the natural frequency, energy transfer is maximized — this is resonance
• At resonance, small inputs can produce large effects (Tacoma Narrows Bridge, wine glass shattering)
• Off-resonance, energy transfer is minimal — the system barely responds

RESONANCE IN BIOLOGY:
• Microorganisms have characteristic resonant frequencies determined by their physical structure
• Cell membranes, viral capsids, and bacterial cell walls each have mechanical resonance points
• At the resonant frequency, electromagnetic energy couples efficiently into the organism's structure
• Above a threshold amplitude, this energy causes structural failure — devitalization
• Healthy human cells have different resonant characteristics than pathogens — selective targeting is possible

WHY PRECISION MATTERS:
• Frequency accuracy determines whether resonance is achieved
• Even small frequency errors reduce energy transfer dramatically
• The P3V4's digital precision ensures accurate frequency delivery
• Legacy analog "Rife machines" suffered from frequency drift and calibration issues
• PulsedTech's modern engineering eliminates the frequency accuracy problems that plagued historical devices

BEYOND SIMPLE RESONANCE:
PulsedTech's research has advanced beyond simple single-frequency resonance into complex pulsed field interactions. The plasma delivery mechanism creates electromagnetic conditions that go beyond what simple RF resonance can achieve — this is part of why the move from RF to plasma was necessary.`,
    tags: ["resonance", "physics", "frequency", "specificity", "targeting"],
    source: "PulsedTech Research / Foundational Physics",
    importance: "high",
  },

  // ═══════════════════════════════════════════════════════════════
  // BIOLOGICAL MECHANISMS
  // ═══════════════════════════════════════════════════════════════
  {
    id: "pt-bio-001",
    category: "biological-mechanisms",
    title: "Bioelectric Conduction in the Human Body",
    content: `The human body is an electromagnetic system. Understanding bioelectric conduction is essential to understanding how plasma frequency therapy interacts with biological systems.

FROM THE RIFE/CRANE ARCHIVES:
The original research documented extensive study of electrical conduction pathways in human anatomy, establishing that:
• The nervous system operates on electrical impulses (15-20,000 cycles per second in auditory range)
• Brain wave frequencies are categorized: Delta (0.5-3.5 Hz), Theta (4-7 Hz), Alpha (8-13 Hz), Beta (14-30+ Hz)
• The body's electrical system has characteristic impedances, conduction pathways, and resonant properties
• Meridian systems (acupuncture points) represent bioelectric conduction pathways
• Polarity exists in the body's electrical system — positive and negative poles with specific therapeutic significance

MODERN UNDERSTANDING:
• Every cell maintains a membrane potential (typically -70mV) — the body is fundamentally electrical
• Ion channels, gap junctions, and neural pathways create an interconnected bioelectric network
• External electromagnetic fields interact with this network through induction and resonance
• The P3V4 plasma field interacts with the body's bioelectric system through field coupling — not direct current
• This non-contact approach respects the body's natural electrical architecture rather than forcing current through it

WHY PLASMA FIELD INTERACTION IS SUPERIOR TO CONTACT ELECTRODES:
Contact-electrode devices force current along the path of least resistance through the body. Plasma field devices create an ambient electromagnetic environment that the body's bioelectric system interacts with naturally. This is a fundamental difference in therapeutic approach.`,
    tags: ["bioelectric", "conduction", "anatomy", "nervous-system", "mechanism"],
    source: "Rife Manual — Conduction in Human Anatomy / PulsedTech Research",
    importance: "medium",
  },
  {
    id: "pt-bio-002",
    category: "biological-mechanisms",
    title: "Pathogen Devitalization — How Frequency Therapy Targets Microorganisms",
    content: `The central therapeutic mechanism of frequency therapy is pathogen devitalization — the selective disruption of disease-causing microorganisms using their specific resonant frequencies.

MECHANISM OF DEVITALIZATION:
1. FREQUENCY IDENTIFICATION: Each pathogen has a Mortal Oscillatory Rate (MOR) determined by its physical structure
2. RESONANT ENERGY DELIVERY: The P3V4 plasma tube delivers electromagnetic energy at the target MOR
3. STRUCTURAL STRESS: Resonant energy transfer creates mechanical stress within the organism's structure
4. STRUCTURAL FAILURE: Above threshold amplitude, the organism's structure fails — it is devitalized
5. IMMUNE CLEANUP: The body's immune system clears the devitalized organisms normally

KEY PRINCIPLES:
• Devitalization is frequency-specific — only organisms with matching resonant frequencies are affected
• Healthy human cells have different resonant characteristics and are not affected at pathogen MORs
• Multiple frequencies can be used in sequence to address multiple pathogens
• Harmonic frequencies may also contribute to devitalization
• The effect has been observed under microscope — organisms exposed to their MOR visibly disintegrate

FROM THE ARCHIVES:
Rife documented direct microscopic observation of pathogen devitalization. Using his Universal Microscope, he could observe living organisms being destroyed in real-time when exposed to their specific MOR. This direct observation — seeing the organism break apart at one specific frequency while remaining intact at all others — was the foundational proof of the concept.

P3V4 APPLICATION:
The P3V4 delivers these frequencies through noble gas plasma, which produces a richer electromagnetic emission spectrum than simple RF. Each protocol in the FFPMA system maps specific conditions to frequency sequences optimized for the P3V4's plasma delivery mechanism.`,
    tags: ["devitalization", "pathogen", "MOR", "mechanism", "therapy"],
    source: "Rife Manual / PulsedTech Research",
    importance: "high",
  },

  // ═══════════════════════════════════════════════════════════════
  // POLARITY & BIOELECTRIC THERAPY
  // ═══════════════════════════════════════════════════════════════
  {
    id: "pt-polarity-001",
    category: "polarity-bioelectrics",
    title: "Polarity Therapy and Magnetic Field Effects",
    content: `The Rife/Crane archives contain extensive documentation on polarity therapy — the therapeutic use of magnetic and bioelectric polarity in the human body.

POLARITY PRINCIPLES:
• The human body has natural electrical polarity — positive and negative poles
• These poles correspond to specific body regions and organ systems
• Magnetic fields interact with the body's polarity to influence health
• The right side of the body and left side have different polarity characteristics
• Polarity points correspond to meridian systems and acupuncture points

POLARITY AND FREQUENCY THERAPY:
• Polarity orientation affects how the body responds to electromagnetic frequencies
• Correct polarity alignment can enhance the effectiveness of frequency therapy
• The original research documented specific polarity configurations for different conditions
• PulsedTech's plasma approach creates field effects that interact with body polarity naturally

EARTH'S MAGNETIC FIELD:
• Earth has a natural magnetic field that influences biological polarity
• Human health is affected by disruptions to the natural electromagnetic environment
• Modern electro-pollution (WiFi, cell towers, power lines) disrupts natural field patterns
• PulsedTech's VitaSet Generator addresses this by restoring Schumann resonance exposure

FROM HOLMAN & DORNEANU:
"Space Age Research Finds the Missing Link to Health from Magnetic Polarity Affecting Earth, Water and Air" — the archives document research connecting Earth's magnetic polarity with water structure, air ionization, and biological health. This research informed PulsedTech's broader approach to electromagnetic health technology.`,
    tags: ["polarity", "magnetic", "bioelectric", "meridian", "therapy"],
    source: "Rife Manual — Polarity Research / Holman & Dorneanu",
    importance: "medium",
  },

  // ═══════════════════════════════════════════════════════════════
  // CLINICAL PROTOCOLS
  // ═══════════════════════════════════════════════════════════════
  {
    id: "pt-clinical-001",
    category: "clinical-protocols",
    title: "P3V4 Session Safety Protocol — Mandatory Guidelines",
    content: `All PulsedTech P3V4 plasma sessions conducted within the FFPMA must follow these safety guidelines without exception.

PRE-SESSION:
1. Inspect plasma tube for cracks, discoloration, or damage before every use
2. Verify cable connections and audio interface setup
3. Confirm frequency protocol is loaded and correct for the session
4. Review member's health history for contraindications
5. Ensure treatment room has proper ventilation
6. Brief the member on what to expect during the session

DURING SESSION:
1. Maintain minimum 12 inches distance from plasma tube to body
2. Never touch the plasma tube while energized
3. Start with lower intensity settings for first-time members
4. Monitor member comfort throughout the session
5. Be prepared to stop immediately if member reports discomfort
6. Keep session within planned duration — do not extend without practitioner review
7. Do not operate near pacemakers or sensitive electronic equipment

POST-SESSION:
1. Monitor for Herxheimer reactions (detox symptoms: fatigue, headache, flu-like symptoms)
2. Advise member to hydrate well after sessions
3. Document session details, frequencies used, duration, and any observations
4. Record member feedback and any side effects
5. Log session in the FFPMA Plasma Device Manager system

CONTRAINDICATIONS:
• Pregnancy (precautionary — insufficient research)
• Pacemakers or implanted electronic medical devices
• Active seizure disorders (some frequencies may trigger episodes)
• Members who cannot maintain minimum distance from tube

HERXHEIMER REACTION MANAGEMENT:
• Herxheimer reactions indicate pathogen die-off — a positive sign but potentially uncomfortable
• Reduce frequency, duration, or intensity for subsequent sessions if reactions are severe
• Ensure adequate hydration and rest between sessions
• Space sessions appropriately — typically 2-3 per week maximum to start`,
    tags: ["safety", "protocol", "P3V4", "clinical", "mandatory"],
    source: "PulsedTech Research / FFPMA Clinical Protocol",
    importance: "critical",
  },
  {
    id: "pt-clinical-002",
    category: "clinical-protocols",
    title: "P3V4 Audio Output Connection — Setup Guide",
    content: `The P3V4 can be driven through its audio input, allowing the FFPMA platform's Frequency Library to directly control frequency output through the plasma device.

AUDIO OUTPUT CONNECTION:
1. Connect computer audio output (3.5mm jack or USB audio interface) to P3V4 audio input
2. In the FFPMA Frequency Library page, select the P3V4 audio interface as the output device
3. Load the desired frequency protocol from the Plasma Device Manager
4. The platform generates precise frequency tones that drive the P3V4

SETUP REQUIREMENTS:
• Computer with audio output (dedicated USB audio interface recommended for precision)
• Audio cable: 3.5mm to appropriate P3V4 input connector
• FFPMA platform access with Frequency Library and Plasma Device Manager
• Calibrated P3V4 device (per manufacturer maintenance schedule)

AUDIO QUALITY CONSIDERATIONS:
• Use a dedicated audio interface for best frequency accuracy (avoid built-in laptop speakers)
• Set audio output to maximum quality (44.1kHz minimum, 96kHz preferred)
• Disable all audio effects, equalizers, and processing in the audio chain
• The FFPMA Frequency Library generates pure waveforms — any processing degrades accuracy

MANUAL ALTERNATIVE:
If audio connection is not available, frequencies can be entered manually on the P3V4 control panel. The Plasma Device Manager provides frequency lists for each protocol that can be used as reference for manual entry.

CALIBRATION:
Run the P3V4 calibration test sequence per manufacturer instructions before each session block to verify frequency accuracy through the audio chain.`,
    tags: ["audio", "connection", "setup", "P3V4", "clinical"],
    source: "PulsedTech Research / FFPMA Integration Guide",
    importance: "high",
  },
  {
    id: "pt-clinical-003",
    category: "clinical-protocols",
    title: "P3V4 Maintenance Schedule",
    content: `Regular maintenance ensures P3V4 accuracy and longevity. Follow PulsedTech's recommended schedule.

DAILY (Before Each Use):
• Visual inspection of plasma tube — check for cracks, discoloration, or gas leakage indicators
• Verify tube illumination is normal (consistent glow, no flickering)
• Check all cable connections are secure

WEEKLY:
• Clean all electrical contacts with appropriate contact cleaner
• Inspect cable integrity — check for fraying, kinks, or damage
• Verify audio interface connection quality (if using computer-driven mode)
• Clean device exterior

MONTHLY:
• Run full calibration test sequence per PulsedTech service manual
• Verify frequency output accuracy across test frequencies
• Check power supply output levels
• Document calibration results in maintenance log

QUARTERLY:
• Full system diagnostic per PulsedTech service manual
• Contact PulsedTech for firmware updates if available
• Review session logs for any anomalies that might indicate equipment issues
• Deep clean all components

ANNUALLY:
• PulsedTech recommends annual service contact for consultation
• Review total usage hours and compare to maintenance guidelines
• Replace any worn cables or connectors
• Full documentation review of maintenance history

LOG EVERYTHING:
All maintenance activities should be documented in the FFPMA Plasma Device Manager. The system tracks device status, calibration dates, and session counts to help practitioners stay on schedule.`,
    tags: ["maintenance", "P3V4", "calibration", "schedule"],
    source: "PulsedTech Research / Device Service Manual",
    importance: "high",
  },

  // ═══════════════════════════════════════════════════════════════
  // VITASET & SCHUMANN RESONANCE
  // ═══════════════════════════════════════════════════════════════
  {
    id: "pt-vitaset-001",
    category: "vitaset-schumann",
    title: "VitaSet Generator — Restoring Earth's Electromagnetic Heartbeat",
    content: `The PulsedTech VitaSet Generator (VSG) is a device designed to restore exposure to Earth's natural electromagnetic resonance — the Schumann Resonance — which modern living environments increasingly block and disrupt.

SCHUMANN RESONANCE:
• Earth's electromagnetic cavity (between the surface and ionosphere) resonates at ~7.83 Hz
• This frequency and its harmonics have been present throughout all of human evolution
• The human brain's alpha-theta transition (~7.83 Hz) correlates with the Schumann fundamental
• Modern buildings (steel, concrete, EM shielding) block natural Schumann resonance exposure
• Electro-pollution from WiFi, cellular, and power systems drowns out the natural field

THE PROBLEM:
Humans evolved in an electromagnetic environment dominated by Earth's Schumann resonance. Modern life removes us from this environment:
• Steel-frame buildings act as Faraday cages, blocking natural EM fields
• Dense urban environments are saturated with artificial EM radiation
• 24/7 exposure to WiFi, Bluetooth, cellular, and power-frequency fields
• Indoor living reduces direct Earth contact (grounding)
• The natural electromagnetic signal our biology expects is increasingly absent

THE VITASET SOLUTION:
The VitaSet Generator recreates the Schumann resonance field in indoor environments:
• Generates 7.83 Hz fundamental with natural harmonic content
• Creates a localized field that restores the electromagnetic environment the body expects
• Non-invasive — operates in the background of living/working spaces
• Addresses the root electromagnetic environment rather than treating symptoms

FROM HOLMAN & DORNEANU:
"Restoring Access to the Heartbeat of the Earth" — the VitaSet represents PulsedTech's recognition that frequency therapy isn't just about targeting pathogens. The body's relationship with Earth's natural electromagnetic environment is fundamental to health. Disruption of this relationship through modern electro-pollution may be a root cause of many chronic conditions.`,
    tags: ["VitaSet", "VSG", "Schumann", "resonance", "electro-pollution"],
    source: "PulsedTech Research — VitaSet Generator Documentation",
    importance: "high",
  },
  {
    id: "pt-vitaset-002",
    category: "vitaset-schumann",
    title: "Electro-Pollution and Its Health Effects",
    content: `PulsedTech Research has published extensive work on the biological effects of electromagnetic radiation and modern electro-pollution.

THE SCOPE OF THE PROBLEM:
• Holman & Dorneanu compiled a 1,043-page resource document on RF and EM effects on biological systems
• Their paper "Electro-Pollution & Earth Resonance" outlines the disconnect between natural and artificial EM environments
• The body's bioelectric systems evolved in Earth's natural EM environment — not in a soup of artificial RF

DOCUMENTED BIOLOGICAL EFFECTS:
• Disruption of circadian rhythms and melatonin production
• Interference with cellular communication and signaling
• Oxidative stress from chronic EM exposure
• Blood-brain barrier permeability changes
• Immune system modulation
• Sleep disruption and neurological effects
• Potential DNA damage at sustained exposure levels

PULSEDTECH'S APPROACH:
Rather than simply warning about electro-pollution, PulsedTech developed practical solutions:
1. VitaSet Generator — restores Schumann resonance in indoor environments
2. Education on EM exposure reduction strategies
3. Understanding of how the P3V4 can help address damage from chronic EM exposure
4. Research into the interaction between artificial EM fields and biological resonance

This is another area where PulsedTech goes beyond "Rife machines." Legacy devices focus only on pathogen frequencies. PulsedTech recognizes that the entire electromagnetic environment matters — addressing electro-pollution is as important as targeting specific conditions.`,
    tags: ["electro-pollution", "EMF", "health-effects", "environment"],
    source: "Holman & Dorneanu — Electro-Pollution & Earth Resonance / RF and EM Effect Resource Documents",
    importance: "medium",
  },

  // ═══════════════════════════════════════════════════════════════
  // SUPPRESSION HISTORY & MEDICAL FREEDOM
  // ═══════════════════════════════════════════════════════════════
  {
    id: "pt-suppression-001",
    category: "suppression-history",
    title: "Historical Suppression of Frequency Therapy",
    content: `The history of frequency therapy is inseparable from its suppression. Understanding this history is essential to understanding why PMA protections are necessary.

DOCUMENTED TIMELINE:
• 1930s: Rife demonstrates frequency-based pathogen devitalization with clinical results
• 1934: Scripps Ranch Clinic trial under Dr. Milbank Johnson shows promising cancer results
• Late 1930s: Rife's laboratory is ransacked, equipment destroyed, research stolen
• 1940s-50s: Systematic suppression of frequency therapy through AMA/medical establishment
• 1960s-70s: John Crane prosecuted and convicted for manufacturing frequency devices
• The conspiracy charge was documented in Case No. 76-5619

FROM THE ARCHIVES:
"In spite of this evidence, this prejudiced board... the AMA suppression has discovered that cancer tumors could be devitalized..." The original documents describe how established medical institutions actively suppressed technology that threatened their revenue model.

Holman & Dorneanu's paper "Hypocrisy of Allopathy: When the Healing Art Became the Business of Medicine" and their research on the Rockefeller foundation's role in shaping modern medicine provide additional historical context.

WHY THIS MATTERS FOR FFPMA:
• Frequency therapy exists outside the FDA-regulated pharmaceutical model
• PMA (Private Member Association) protections under constitutional law provide the legal framework to practice
• First, Ninth, Tenth, and Fourteenth Amendment protections are the constitutional basis
• The FFPMA's legal division (JURIS, LEXICON, AEGIS agents) is specifically trained on these protections
• Members and practitioners operate within a private association, not public commerce

This is not ancient history — regulatory hostility toward frequency-based therapies continues. PMA structure is not optional, it is essential.`,
    tags: ["suppression", "history", "AMA", "PMA", "constitutional", "legal"],
    source: "Rife Manual / Holman & Dorneanu / FFPMA Legal Framework",
    importance: "high",
  },

  // ═══════════════════════════════════════════════════════════════
  // RAPID AGE REGRESSION (RAG) PROTOCOL
  // ═══════════════════════════════════════════════════════════════
  {
    id: "pt-rag-001",
    category: "age-regression",
    title: "Rapid Age Regression (RAG) Protocol — PulsedTech Cutting-Edge Research",
    content: `The Rapid Age Regression (RAG) Protocol represents PulsedTech's most advanced current research — pushing frequency and plasma technology into longevity and biological age reversal.

OVERVIEW:
The RAG Protocol is an active research program by PulsedTech investigating the use of pulsed plasma frequencies, telomerase activation, and biological age reversal strategies. This is documented in the in-progress publication "IMMORTAL — RAG — 2025."

KEY RESEARCH AREAS:
• Telomerase activation through specific frequency protocols
• Biological age markers and measurement (epigenetic clocks)
• Frequency combinations that promote cellular regeneration
• Integration with other longevity strategies (peptides, nutrition, lifestyle)
• Measurable biological age reversal targets (documented claims of 30+ years regression)

WHY THIS MATTERS:
The RAG Protocol demonstrates that PulsedTech is not stuck in the past. While "Rife machine" manufacturers are still trying to copy 1930s technology, PulsedTech is researching biological age reversal using modern plasma technology combined with cutting-edge longevity science.

This research aligns with FFPMA's mission of comprehensive health optimization — not just disease treatment, but fundamental health improvement and age regression.

STATUS: Active research, in-progress publication (2025). Protocol details available through PulsedTech Research directly.

FFPMA INTEGRATION: The RAG Protocol concepts are being integrated into the platform's protocol assembly system, particularly for members focused on longevity and regenerative health.`,
    tags: ["RAG", "age-regression", "telomerase", "longevity", "cutting-edge"],
    source: "PulsedTech Research — IMMORTAL RAG Protocol (2025, In-Work)",
    importance: "high",
  },

  // ═══════════════════════════════════════════════════════════════
  // BUYING GUIDE & DEVICE SELECTION
  // ═══════════════════════════════════════════════════════════════
  {
    id: "pt-buying-001",
    category: "buying-guide",
    title: "10 Buying Considerations for Resonant Frequency & Precision Pulsed Plasma Instruments",
    content: `Holman & Dorneanu published comprehensive buying guidance for anyone evaluating frequency therapy devices. This guide effectively explains why most devices on the market are inadequate.

THE 10 CONSIDERATIONS (summarized):

1. FREQUENCY ACCURACY: Does the device deliver the exact frequency programmed? Many cheap devices have significant frequency drift. The P3V4 uses precision digital frequency generation.

2. WAVEFORM QUALITY: What waveform is actually produced? Claimed square waves often show ringing, overshoot, and distortion. Clean waveforms are essential for proper harmonic content.

3. POWER DELIVERY: How much energy actually reaches the target? Contact electrodes lose energy to skin impedance. Plasma tubes deliver energy through field effects.

4. FREQUENCY RANGE: What range can the device cover? Many devices are limited to audio frequencies (20 Hz - 20 kHz). The P3V4 covers 1 Hz to 10 MHz.

5. PLASMA vs. RF vs. CONTACT: Understand the fundamental delivery mechanism. Plasma is superior for the reasons documented elsewhere in this knowledge base.

6. ENGINEERING QUALITY: Is the device engineered to medical-grade standards or assembled from hobby components?

7. RESEARCH BASIS: Is the manufacturer working from primary research or copying internet frequency lists?

8. CONTINUED DEVELOPMENT: Is the manufacturer still researching and improving, or selling the same device unchanged for years?

9. SAFETY FEATURES: Does the device include proper safety engineering (overcurrent protection, frequency validation, etc.)?

10. SUPPORT & DOCUMENTATION: Is comprehensive documentation and training available?

THE BOTTOM LINE: Most "Rife machines" on the market fail on multiple criteria. PulsedTech's P3V4 was engineered from the ground up by the team that holds the original research archives. Within the FFPMA, the answer is simple: PulsedTech only.`,
    tags: ["buying-guide", "evaluation", "quality", "comparison"],
    source: "Holman & Dorneanu — 10 Buying Considerations for Resonant Frequency & Precision Pulsed Plasma Instruments",
    importance: "high",
  },
  {
    id: "pt-buying-002",
    category: "buying-guide",
    title: "Molecular Signature Research — Beyond Simple Frequency Lists",
    content: `PulsedTech's molecular signature research represents another area where their approach fundamentally differs from legacy "Rife machine" manufacturers.

MOLECULAR SIGNATURE CONCEPT:
• Every molecule has a unique electromagnetic signature determined by its atomic structure and bonding
• This signature can be detected, characterized, and potentially emulated
• The concept extends beyond simple resonant frequencies to include complex spectral profiles
• This is orders of magnitude more sophisticated than "one frequency for one condition" approaches

FROM HOLMAN & DORNEANU:
Their paper "Molecular Signature" and related research into "Molecular Emulation — The Unregulatable Therapy" explores how understanding molecular electromagnetic signatures opens therapeutic possibilities that simple frequency lists cannot achieve.

WHY THIS MATTERS:
• Legacy "Rife machines" work from static frequency lists — "use X Hz for condition Y"
• PulsedTech is researching dynamic, signature-based approaches
• Molecular signature understanding could enable personalized frequency protocols based on individual molecular analysis
• This is active, forward-looking research — not 50-year-old technology being repackaged

INTEGRATION WITH FFPMA:
As PulsedTech's molecular signature research matures, findings will be integrated into the FFPMA's Protocol Assembly System, enabling more precise and personalized frequency therapy protocols than static frequency lists can provide.`,
    tags: ["molecular-signature", "research", "emulation", "advanced"],
    source: "Holman & Dorneanu — Molecular Signature / Molecular Emulation Research",
    importance: "medium",
  },
];

export function getKBByCategory(categoryId: string): KnowledgeBaseEntry[] {
  return PULSEDTECH_KNOWLEDGE_BASE.filter(e => e.category === categoryId);
}

export function searchKnowledgeBase(query: string): KnowledgeBaseEntry[] {
  const q = query.toLowerCase();
  const terms = q.split(/\s+/).filter(t => t.length > 2);

  return PULSEDTECH_KNOWLEDGE_BASE
    .map(entry => {
      const searchText = `${entry.title} ${entry.content} ${entry.tags.join(" ")}`.toLowerCase();
      const score = terms.reduce((s, term) => {
        const matches = (searchText.match(new RegExp(term, "g")) || []).length;
        return s + matches;
      }, 0);
      return { entry, score };
    })
    .filter(r => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(r => r.entry);
}

export function getKBStats() {
  const categories = new Map<string, number>();
  let critical = 0, high = 0, medium = 0, reference = 0;

  PULSEDTECH_KNOWLEDGE_BASE.forEach(e => {
    categories.set(e.category, (categories.get(e.category) || 0) + 1);
    if (e.importance === "critical") critical++;
    else if (e.importance === "high") high++;
    else if (e.importance === "medium") medium++;
    else reference++;
  });

  return {
    totalEntries: PULSEDTECH_KNOWLEDGE_BASE.length,
    categories: Object.fromEntries(categories),
    byImportance: { critical, high, medium, reference },
    totalCategories: PULSEDTECH_KB_CATEGORIES.length,
  };
}
