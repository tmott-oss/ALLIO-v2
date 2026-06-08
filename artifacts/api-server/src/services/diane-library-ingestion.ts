import { db } from "../db";
import { dianeKnowledge } from "@shared/schema";
import { sql } from "drizzle-orm";
import { listFilesInFolder, downloadFile } from "./google-drive-full";
import { extractTextFromBuffer } from "./library-ingestion";
import { triggerAsyncIngest } from "./rag-ingestion";

const LIBRARY_FOLDER_ID = "1s6EdFtZ7dZY7utr8J843CFxyAjuuwHPX";

const EXCLUDED_FOLDERS = [
  "Bhagavad Gita",
  "Ancient Greek Text",
  "Key of Solomon",
  "Religious Books",
  "Ayurvedic , Taoism, Various Ancient Text",
  "Self Help Motivational",
  "Michaels Lectures",
  "Holtorf presentation",
];

type DianeCategory =
  | "therapy_protocol"
  | "recipe"
  | "supplement"
  | "detox"
  | "diet_plan"
  | "healing_modality"
  | "research"
  | "case_study";

const FOLDER_CATEGORY_MAP: Record<string, DianeCategory> = {
  "Cancer Books": "research",
  "Nutrition Books": "diet_plan",
  "Nutrition & Supplements": "supplement",
  "Trace Minerals and Disease": "supplement",
  "Clinical Protocols": "therapy_protocol",
  "Holistic Modalities": "healing_modality",
  "IV Therapy & Regenerative": "therapy_protocol",
  "IV Therapy Books": "therapy_protocol",
  "Herbal Medicine Books": "healing_modality",
  "Chinese Herbal Medicine Books": "healing_modality",
  "Homeopathic Books": "healing_modality",
  "Natural Medicine Books": "healing_modality",
  "Alternative Medicine Books": "healing_modality",
  "Frequency, Chakra, Cellular Voltage Healing Books": "healing_modality",
  "DMSO Books": "therapy_protocol",
  "Hydrogen Peroxide Books": "therapy_protocol",
  "Baking Soda": "therapy_protocol",
  "Prebiotics, Probiotics, Antibiotics Books": "supplement",
  "Microbiome": "research",
  "Epigenetics Books": "research",
  "Amino Acids, Peptides, Proteins Books": "supplement",
  "Parasite Books": "research",
  "Epstein Barr Virus Books": "research",
  "Cannabinoid books": "healing_modality",
  "Musculoskeletal Books": "therapy_protocol",
  "Cholesterol Books": "research",
  "Thyroid Books": "research",
  "Iodine Books": "supplement",
  "Rapid Virus Recovery Books": "therapy_protocol",
  "Plant Biology Books": "research",
  "Pharmaceutical Books": "research",
  "Chiropractic books": "therapy_protocol",
  "High Level Science": "research",
  "General Reference": "research",
  "Research documents": "research",
  "Research  documents": "research",
  "Holistic care docs": "healing_modality",
  "Ozonated Glycerin": "therapy_protocol",
  "Pharmacopoeia Entire Books Various Countries": "research",
  "Tesla Books": "research",
  "Case Studies": "case_study",
  "Research": "research",
  "Constitutional Health Freedom": "research",
  "Brand Assets": "research",
};

function getCategoryForFolder(folderName: string): DianeCategory {
  if (FOLDER_CATEGORY_MAP[folderName]) return FOLDER_CATEGORY_MAP[folderName];
  const lower = folderName.toLowerCase();
  if (lower.includes("protocol") || lower.includes("therapy")) return "therapy_protocol";
  if (lower.includes("recipe") || lower.includes("cook") || lower.includes("diet")) return "diet_plan";
  if (lower.includes("supplement") || lower.includes("mineral") || lower.includes("vitamin")) return "supplement";
  if (lower.includes("detox") || lower.includes("cleanse")) return "detox";
  if (lower.includes("herbal") || lower.includes("holistic") || lower.includes("natural")) return "healing_modality";
  return "research";
}

function cleanBookTitle(fileName: string): string {
  return fileName
    .replace(/\.pdf$/i, "")
    .replace(/\(z-lib\.org\)/gi, "")
    .replace(/\( PDFDrive \)/gi, "")
    .replace(/\(PDFDrive\)/gi, "")
    .replace(/\(\d+\)$/g, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncateContent(text: string, maxChars: number = 50000): string {
  if (text.length <= maxChars) return text;
  return text.substring(0, maxChars) + "\n\n[Content truncated — full text available in RAG embeddings]";
}

function generateTags(folderName: string, fileName: string): string[] {
  const tags: string[] = [];
  const lower = (folderName + " " + fileName).toLowerCase();

  const tagMap: Record<string, string[]> = {
    cancer: ["cancer", "oncology"],
    gerson: ["gerson therapy", "detox", "juicing"],
    nutrition: ["nutrition", "diet"],
    supplement: ["supplements"],
    herbal: ["herbal medicine", "botanicals"],
    homeopathic: ["homeopathy"],
    dmso: ["dmso", "pain relief"],
    peptide: ["peptides", "amino acids"],
    frequency: ["frequency medicine", "energy healing"],
    parasite: ["parasitology", "antiparasitic"],
    thyroid: ["thyroid", "endocrine"],
    iodine: ["iodine", "thyroid support"],
    microbiome: ["microbiome", "gut health"],
    epigenetic: ["epigenetics", "gene expression"],
    cholesterol: ["cholesterol", "cardiovascular"],
    chiropractic: ["chiropractic", "musculoskeletal"],
    cannabis: ["cannabinoids", "endocannabinoid"],
    probiotic: ["probiotics", "gut flora"],
    virus: ["virology", "antiviral"],
    hydrogen: ["hydrogen peroxide", "oxidative therapy"],
    baking: ["alkaline therapy"],
    ozone: ["ozone therapy", "oxidative medicine"],
    iv: ["iv therapy", "intravenous"],
    tesla: ["tesla", "electromagnetic"],
    fungus: ["antifungal", "candida"],
    ketosis: ["ketosis", "ketogenic", "metabolic therapy"],
    metabolic: ["metabolic", "metabolism"],
  };

  for (const [key, values] of Object.entries(tagMap)) {
    if (lower.includes(key)) tags.push(...values);
  }

  tags.push("book", "ff-pma-library");
  return [...new Set(tags)];
}

export interface IngestionProgress {
  totalFolders: number;
  processedFolders: number;
  totalFiles: number;
  processedFiles: number;
  successCount: number;
  skipCount: number;
  errorCount: number;
  errors: { file: string; error: string }[];
  currentFile?: string;
}

export async function ingestDriveLibraryForDiane(
  options: {
    dryRun?: boolean;
    maxFiles?: number;
    folderFilter?: string[];
    onProgress?: (progress: IngestionProgress) => void;
  } = {}
): Promise<IngestionProgress> {
  const { dryRun = false, maxFiles, folderFilter, onProgress } = options;

  const progress: IngestionProgress = {
    totalFolders: 0,
    processedFolders: 0,
    totalFiles: 0,
    processedFiles: 0,
    successCount: 0,
    skipCount: 0,
    errorCount: 0,
    errors: [],
  };

  const allFolders = await listFilesInFolder(LIBRARY_FOLDER_ID);
  const folders = allFolders.filter(
    (f) =>
      f.mimeType === "application/vnd.google-apps.folder" &&
      !EXCLUDED_FOLDERS.some((ex) => f.name?.includes(ex))
  );

  if (folderFilter && folderFilter.length > 0) {
    const filtered = folders.filter((f) =>
      folderFilter.some((filter) => f.name?.toLowerCase().includes(filter.toLowerCase()))
    );
    progress.totalFolders = filtered.length;
  } else {
    progress.totalFolders = folders.length;
  }

  const activeFolders = folderFilter
    ? folders.filter((f) =>
        folderFilter.some((filter) => f.name?.toLowerCase().includes(filter.toLowerCase()))
      )
    : folders;

  console.log(`[Diane Library] Starting ingestion of ${activeFolders.length} folders${dryRun ? " (DRY RUN)" : ""}`);

  for (const folder of activeFolders) {
    if (maxFiles && progress.successCount >= maxFiles) break;

    const folderName = folder.name || "Unknown";
    const category = getCategoryForFolder(folderName);
    console.log(`[Diane Library] Processing folder: ${folderName} (category: ${category})`);

    try {
      const files = await listFilesInFolder(folder.id);
      const pdfs = files.filter((f) => f.name?.toLowerCase().endsWith(".pdf"));

      let subfolders = files.filter((f) => f.mimeType === "application/vnd.google-apps.folder");
      for (const sub of subfolders) {
        const subFiles = await listFilesInFolder(sub.id);
        const subPdfs = subFiles.filter((f) => f.name?.toLowerCase().endsWith(".pdf"));
        pdfs.push(...subPdfs);
      }

      progress.totalFiles += pdfs.length;

      for (const pdf of pdfs) {
        if (maxFiles && progress.successCount >= maxFiles) break;

        const title = cleanBookTitle(pdf.name || "Unknown");
        progress.currentFile = title;
        onProgress?.(progress);

        const existing = await db
          .select({ id: dianeKnowledge.id })
          .from(dianeKnowledge)
          .where(sql`drive_file_id = ${pdf.id}`)
          .limit(1);

        if (existing.length > 0) {
          console.log(`[Diane Library] Already exists: ${title}`);
          progress.skipCount++;
          progress.processedFiles++;
          continue;
        }

        const existingByTitle = await db
          .select({ id: dianeKnowledge.id })
          .from(dianeKnowledge)
          .where(sql`title = ${title}`)
          .limit(1);

        if (existingByTitle.length > 0) {
          console.log(`[Diane Library] Title already exists: ${title}`);
          progress.skipCount++;
          progress.processedFiles++;
          continue;
        }

        if (dryRun) {
          console.log(`[Diane Library] [DRY RUN] Would ingest: ${title} (${category})`);
          progress.successCount++;
          progress.processedFiles++;
          continue;
        }

        try {
          console.log(`[Diane Library] Downloading: ${title}...`);
          const buffer = await downloadFile(pdf.id);
          if (!buffer || buffer.length < 100) {
            console.log(`[Diane Library] Empty/tiny file, skipping: ${title}`);
            progress.skipCount++;
            progress.processedFiles++;
            continue;
          }

          console.log(`[Diane Library] Extracting text (${(buffer.length / 1024 / 1024).toFixed(1)}MB)...`);
          let text: string;
          try {
            text = await extractTextFromBuffer(buffer, "application/pdf", pdf.name || "file.pdf");
          } catch (extractErr: any) {
            console.error(`[Diane Library] PDF extraction failed for ${title}: ${extractErr.message}`);
            progress.errors.push({ file: title, error: `PDF extraction: ${extractErr.message}` });
            progress.errorCount++;
            progress.processedFiles++;
            continue;
          }

          if (text.trim().length < 100) {
            console.log(`[Diane Library] Extracted text too short (<100 chars), skipping: ${title}`);
            progress.skipCount++;
            progress.processedFiles++;
            continue;
          }

          const content = truncateContent(text);
          const summary = text.substring(0, 500).replace(/\s+/g, " ").trim() + "...";
          const tags = generateTags(folderName, pdf.name || "");

          const [inserted] = await db
            .insert(dianeKnowledge)
            .values({
              category,
              title,
              summary,
              content,
              sourceDocument: pdf.name || "Unknown",
              driveFileId: pdf.id,
              tags,
              relatedProducts: [],
              relatedGenes: [],
              isActive: true,
            })
            .returning();

          triggerAsyncIngest("diane_knowledge", String(inserted.id));
          console.log(`[Diane Library] Ingested: ${title} (id: ${inserted.id}, ${(text.length / 1000).toFixed(0)}K chars)`);
          progress.successCount++;
        } catch (fileErr: any) {
          console.error(`[Diane Library] Error processing ${title}: ${fileErr.message}`);
          progress.errors.push({ file: title, error: fileErr.message });
          progress.errorCount++;
        }

        progress.processedFiles++;
        onProgress?.(progress);
      }
    } catch (folderErr: any) {
      console.error(`[Diane Library] Error scanning folder ${folderName}: ${folderErr.message}`);
      progress.errors.push({ file: `Folder: ${folderName}`, error: folderErr.message });
      progress.errorCount++;
    }

    progress.processedFolders++;
    onProgress?.(progress);
  }

  progress.currentFile = undefined;
  console.log(`[Diane Library] Ingestion complete: ${progress.successCount} added, ${progress.skipCount} skipped, ${progress.errorCount} errors`);
  return progress;
}
