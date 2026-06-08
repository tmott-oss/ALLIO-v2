import {
  listOneDriveFiles,
  uploadToOneDrive,
  createOneDriveFolder,
  getOneDriveFileUrl,
  downloadFromOneDrive,
  searchOneDrive,
} from "./onedrive";
import { db } from "../db";
import { pmaFilingDocuments, clinics } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import { logger } from "../lib/logger";

const PMA_ROOT_FOLDER = "FFPMA Network";
const TRUSTEE_PROTOCOLS_FOLDER = "New Trustee Protocols";

function sanitizeFolderName(name: string): string {
  return name.replace(/[<>:"/\\|?*]/g, "-").replace(/\s+/g, " ").trim();
}

function getDocumentFileName(documentType: string): string {
  const typeMap: Record<string, string> = {
    articles: "Articles of Association",
    bylaws: "Bylaws",
    umc: "Unified Membership Contract (FFPMA-UMC-2.0)",
    naa: "Network Affiliation Agreement (FFPMA-NAA-1.0)",
  };
  const typeName = typeMap[documentType] || documentType;
  return `${typeName}.md`;
}

async function ensureFolderExists(folderName: string, parentPath?: string): Promise<void> {
  try {
    await createOneDriveFolder(folderName, parentPath);
  } catch (err: any) {
    const code = err.code || err.statusCode;
    const body = typeof err.body === "string" ? err.body : JSON.stringify(err.body || "");
    const isConflict = code === 409 || code === "nameAlreadyExists" || body.includes("nameAlreadyExists");
    if (!isConflict) {
      throw err;
    }
  }
}

export async function ensurePmaFolderStructure(clinicName: string): Promise<string> {
  const safeName = sanitizeFolderName(clinicName);
  await ensureFolderExists(PMA_ROOT_FOLDER);
  await ensureFolderExists(safeName, PMA_ROOT_FOLDER);
  return `${PMA_ROOT_FOLDER}/${safeName}`;
}

export async function uploadPmaDocumentToOneDrive(
  clinicId: string,
  documentId: string,
  documentType: string,
  content: string,
  pmaName: string,
): Promise<{ path: string; url: string }> {
  const folderPath = await ensurePmaFolderStructure(pmaName);
  const fileName = getDocumentFileName(documentType);

  const buffer = Buffer.from(content, "utf-8");
  await uploadToOneDrive(fileName, buffer, folderPath);

  let url = "";
  try {
    url = await getOneDriveFileUrl(`${folderPath}/${fileName}`);
  } catch {
    url = "";
  }

  const filePath = `${folderPath}/${fileName}`;

  await db
    .update(pmaFilingDocuments)
    .set({ oneDrivePath: filePath, oneDriveUrl: url })
    .where(and(eq(pmaFilingDocuments.id, documentId), eq(pmaFilingDocuments.clinicId, clinicId)));

  logger.info(`[OneDrive PMA] Uploaded ${fileName} to ${filePath}`);
  return { path: filePath, url };
}

export async function uploadAllClinicDocsToOneDrive(clinicId: string): Promise<{
  uploaded: number;
  errors: string[];
}> {
  const [clinic] = await db.select().from(clinics).where(eq(clinics.id, clinicId));
  if (!clinic) throw new Error("Clinic not found");

  const docs = await db
    .select()
    .from(pmaFilingDocuments)
    .where(eq(pmaFilingDocuments.clinicId, clinicId));

  const pmaName = clinic.pmaName || clinic.name;
  let uploaded = 0;
  const errors: string[] = [];

  for (const doc of docs) {
    if (!doc.content) continue;
    try {
      await uploadPmaDocumentToOneDrive(clinicId, doc.id, doc.documentType, doc.content, pmaName);
      uploaded++;
    } catch (err: any) {
      const msg = `Failed to upload ${doc.title}: ${err.message}`;
      logger.error(`[OneDrive PMA] ${msg}`);
      errors.push(msg);
    }
  }

  return { uploaded, errors };
}

export async function listClinicOneDriveFiles(clinicId: string): Promise<any[]> {
  const [clinic] = await db.select().from(clinics).where(eq(clinics.id, clinicId));
  if (!clinic) throw new Error("Clinic not found");

  const pmaName = clinic.pmaName || clinic.name;
  const folderPath = `${PMA_ROOT_FOLDER}/${sanitizeFolderName(pmaName)}`;

  try {
    return await listOneDriveFiles(folderPath);
  } catch (err: any) {
    if (err.statusCode === 404 || err.code === "itemNotFound") {
      return [];
    }
    throw err;
  }
}

export async function downloadClinicDocument(clinicId: string, fileName: string): Promise<Buffer> {
  const [clinic] = await db.select().from(clinics).where(eq(clinics.id, clinicId));
  if (!clinic) throw new Error("Clinic not found");

  const pmaName = clinic.pmaName || clinic.name;
  const filePath = `${PMA_ROOT_FOLDER}/${sanitizeFolderName(pmaName)}/${fileName}`;
  return downloadFromOneDrive(filePath);
}

export async function getOneDriveSyncStatus(): Promise<{
  connected: boolean;
  rootFolderExists: boolean;
  clinicFolders: string[];
  trusteeProtocolsFolderExists: boolean;
  error?: string;
}> {
  let connected = false;
  let rootFolderExists = false;
  let clinicFolders: string[] = [];
  let trusteeProtocolsFolderExists = false;

  try {
    const files = await listOneDriveFiles(PMA_ROOT_FOLDER);
    connected = true;
    rootFolderExists = true;
    clinicFolders = files.filter((f: any) => f.folder).map((f: any) => f.name);
  } catch (err: any) {
    if (err.statusCode === 404 || err.code === "itemNotFound") {
      connected = true;
    } else {
      return { connected: false, rootFolderExists: false, clinicFolders: [], trusteeProtocolsFolderExists: false, error: err.message };
    }
  }

  try {
    await listOneDriveFiles(TRUSTEE_PROTOCOLS_FOLDER);
    trusteeProtocolsFolderExists = true;
  } catch (err: any) {
    if (err.statusCode !== 404 && err.code !== "itemNotFound") {
      logger.warn("[OneDrive PMA] Trustee protocols folder check failed:", err.message);
    }
  }

  return { connected, rootFolderExists, clinicFolders, trusteeProtocolsFolderExists };
}

export async function listTrusteeProtocolFiles(): Promise<any[]> {
  try {
    return await listOneDriveFiles(TRUSTEE_PROTOCOLS_FOLDER);
  } catch (err: any) {
    if (err.statusCode === 404 || err.code === "itemNotFound") {
      return [];
    }
    throw err;
  }
}

export async function downloadTrusteeProtocolFile(fileName: string): Promise<Buffer> {
  return downloadFromOneDrive(`${TRUSTEE_PROTOCOLS_FOLDER}/${fileName}`);
}

export async function getTrusteeProtocolFileUrl(fileName: string): Promise<string> {
  return getOneDriveFileUrl(`${TRUSTEE_PROTOCOLS_FOLDER}/${fileName}`);
}

export async function uploadTrusteeProtocolFile(
  fileName: string,
  content: Buffer,
): Promise<{ path: string; url: string }> {
  await ensureFolderExists(TRUSTEE_PROTOCOLS_FOLDER);
  await uploadToOneDrive(fileName, content, TRUSTEE_PROTOCOLS_FOLDER);

  let url = "";
  try {
    url = await getOneDriveFileUrl(`${TRUSTEE_PROTOCOLS_FOLDER}/${fileName}`);
  } catch {
    url = "";
  }

  const filePath = `${TRUSTEE_PROTOCOLS_FOLDER}/${fileName}`;
  logger.info(`[OneDrive PMA] Uploaded trustee protocol: ${filePath}`);
  return { path: filePath, url };
}
