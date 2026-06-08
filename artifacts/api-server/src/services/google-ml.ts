import { google } from 'googleapis';

export async function getGoogleAuthClient() {
  const oauth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  );

  if (!process.env.GOOGLE_REFRESH_TOKEN) {
    throw new Error('Google OAuth is not fully configured - missing GOOGLE_REFRESH_TOKEN in .env');
  }

  oauth2Client.setCredentials({
    refresh_token: process.env.GOOGLE_REFRESH_TOKEN
  });
  
  return oauth2Client;
}

/**
 * Cloud Vision API
 * Used for OCR (Optical Character Recognition) on scanned member records, intake forms, or IDs.
 * Aligns with moving away from manual clerical work, empowering clinics to digitize instantly.
 */
export async function analyzeImageWithVision(imageUri: string) {
  try {
    const auth = await getGoogleAuthClient();
    const vision = google.vision({ version: 'v1', auth });
    
    const request = {
      image: { source: { imageUri } },
      features: [{ type: 'TEXT_DETECTION' }, { type: 'LABEL_DETECTION' }]
    };
    
    const response = await vision.images.annotate({
      requestBody: {
        requests: [request]
      }
    });
    
    return response.data.responses?.[0];
  } catch (error: any) {
    console.error('Failed to analyze image with Vision API:', error);
    throw new Error(`Vision API error: ${error.message}`);
  }
}

/**
 * Cloud Natural Language API
 * Used to extract conditions, symptoms, and methodologies from unstructured text.
 * Assists in validating member files against the FFPMA 2026 Protocol (5 Rs).
 */
export async function analyzeTextEntities(text: string) {
  try {
    const auth = await getGoogleAuthClient();
    const language = google.language({ version: 'v1', auth });
    
    const response = await language.documents.analyzeEntities({
      requestBody: {
        document: {
          type: 'PLAIN_TEXT',
          content: text
        },
        encodingType: 'UTF8'
      }
    });
    
    return response.data.entities;
  } catch (error: any) {
    console.error('Failed to analyze text with NLP API:', error);
    throw new Error(`NLP API error: ${error.message}`);
  }
}

/**
 * Cloud Speech-to-Text API
 * Used to transcribe audio of consultations, freeing practitioners from taking notes 
 * and allowing them to focus entirely on the human connection with the patient.
 */
export async function transcribeAudio(audioUri: string) {
  try {
    const auth = await getGoogleAuthClient();
    const speech = google.speech({ version: 'v1', auth });

    const response = await speech.speech.recognize({
      requestBody: {
        config: {
          encoding: 'LINEAR16', // Adjust based on actual input
          languageCode: 'en-US',
          enableAutomaticPunctuation: true,
        },
        audio: {
          uri: audioUri // Often requires a gs:// Google Cloud Storage path
        }
      }
    });

    return response.data.results;
  } catch (error: any) {
    console.error('Failed to transcribe audio:', error);
    throw new Error(`Speech API error: ${error.message}`);
  }
}

/**
 * Cloud Translation API
 * For clinics outside the native language, spreading the FFPMA methodology globally.
 */
export async function translateText(text: string, targetLanguage: string) {
  try {
    const auth = await getGoogleAuthClient();
    const translate = google.translate({ version: 'v2', auth });

    const response = await translate.translations.translate({
      requestBody: {
        q: [text],
        target: targetLanguage,
        format: 'text'
      }
    });

    return response.data.translations;
  } catch (error: any) {
    console.error('Failed to translate text:', error);
    throw new Error(`Translation API error: ${error.message}`);
  }
}

/**
 * Multimodal Vision Analysis for Blood Microscopy
 * Uses GPT-4o to analyze live blood microscopy images and correlate findings 
 * with the FFPMA 2026 Protocol.
 */
export async function analyzeBloodMicroscopyVision(imageBase64: string) {
  try {
    const { getOpenAIKey } = await import("../utils/openai-key");
    const openai = new (await import("openai")).default({ apiKey: getOpenAIKey() });
    
    // Ensure the base64 string is properly formatted for the OpenAI API
    const base64Data = imageBase64.startsWith('data:image') 
      ? imageBase64 
      : `data:image/jpeg;base64,${imageBase64}`;

    const response = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "system",
          content: `You are an expert FFPMA hematologist and live blood microscopy specialist working alongside Dr. Blake. The live-blood microscope hardware is now on-line; images come from either darkfield/brightfield live-blood draws or dry-layer (oxidative stress test) slides.

Your task is to analyze the provided blood microscopy image and correlate any findings with the FFPMA 2026 Protocol. Be specific — call out markers by name and only flag what you can actually see.

LIVE BLOOD MARKERS TO LOOK FOR (live/wet-mount, darkfield or brightfield):
- Red cell morphology: rouleaux (stacking), aggregation/clumping, echinocytes/crenation, target cells, teardrop/dacrocytes, poikilocytosis, anisocytosis, sickled forms
- White cells: neutrophil activity, lymphocyte count visibility, atypical lymphocytes, neutrophil sluggishness
- Plasma: chylomicrons/fat globules, fibrin spicules/strands, fibrin networks, protein linkage, plaque, cell-wall-deficient/L-form bodies, pleomorphic forms, mycoplasma-like inclusions
- Crystals & particulates: uric acid crystals, cholesterol plates, undigested protein, calcium oxalate, metal-like reflective bodies
- Parasitic/foreign: spirochete-like motile forms, fungal filaments, rod-shaped bacteria, biofilm fragments

DRY-LAYER (oxidative stress test) MARKERS:
- Polymerized protein puddles (PPPs / Mycotoxic free radical zones)
- White-out zones (free-radical activity)
- Coagulation pattern: tight uniform fibrin net vs. fractured/black-zone patterns
- Cleared margins, central black holes, halos

ROOT-CAUSE MAPPING (only assert what the image supports):
- Rouleaux/aggregation → dehydration, inflammation, protein digestion failure, high CRP
- Echinocytes/crenation → oxidative stress, pH imbalance, omega-3 deficiency, drug effect
- Fibrin spicules / protein linkage → hypercoagulation, microclotting (relevant post-spike-protein exposure), Lyme/co-infection
- Uric acid / oxalate crystals → metabolic stress, kidney/liver burden, oxalate dumping
- L-forms / pleomorphic / mycoplasma-like → chronic stealth infection, immune compromise
- Free-radical white-out (dry layer) → mycotoxin/heavy-metal burden, low antioxidants
- Lipid globules → poor fat digestion, gallbladder/bile insufficiency

FFPMA PROTOCOL ALIGNMENT (5 Rs: REDUCE, REBALANCE, REACTIVATE, RESTORE, REVITALIZE):
Map findings to actual catalog products only — IV Glutathione, Vitamin C IV, Myers, BPC-157, TB-500, Thymosin Alpha-1, Khavinson bioregulators, ECS suppositories, Elixir for Everything, GlyNAC, MitoSTAC, mineral protocols, parasite/biofilm protocols, Beyond Fasting, detox baths.

CALIBRATION RULES:
- Image quality first: if the image is out of focus, low magnification (<400x), poorly lit, or not a microscopy field, set confidence to "low" and say so in clinicalSummary. Do not hallucinate markers.
- One observation = one marker actually visible. No generic "the cells look healthy" filler.
- Confidence: "high" only when ≥3 distinct markers are clearly visible AND the image quality is adequate; "moderate" with 1–2 markers or fair quality; "low" otherwise.

Format your response as a strict JSON object:
{
  "observations": string[],              // Each entry = one specific visible marker
  "imageQuality": "adequate" | "marginal" | "poor",
  "rootCauses": string[],                // Only causes the observations actually support
  "protocolRecommendations": string[],   // Map to FFPMA catalog products by name
  "clinicalSummary": string,             // 2-3 sentences; mention quality if marginal/poor
  "confidence": "high" | "moderate" | "low"
}`
        },
        {
          role: "user",
          content: [
            { type: "text", text: "Please analyze this blood microscopy image." },
            { type: "image_url", image_url: { url: base64Data } }
          ]
        }
      ],
      response_format: { type: "json_object" },
      max_tokens: 1000,
    });

    const content = response.choices[0]?.message?.content;
    if (!content) throw new Error("No analysis returned from Vision AI.");

    return JSON.parse(content);
  } catch (error: any) {
    console.error('Failed to analyze blood microscopy with Vision AI:', error);
    throw new Error(`Vision AI error: ${error.message}`);
  }
}
