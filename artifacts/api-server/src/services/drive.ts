import { google } from 'googleapis';
import { circuitBreakers } from '../lib/circuit-breaker';
import { outboundLimiters } from '../lib/rate-limiter';
import { logger } from '../lib/logger';
import * as fs from 'fs';
import * as path from 'path';

// Official Allio Drive folder ID — single source of truth.
// Folder name in Drive: "Allio". Override via ALLIO_ROOT_FOLDER_ID env var if ever moved.
// https://drive.google.com/drive/folders/16wOdbJPoOVOz5GE0mtlzf84c896JX1UC
export const ALLIO_ROOT_FOLDER_ID = process.env.ALLIO_ROOT_FOLDER_ID || "16wOdbJPoOVOz5GE0mtlzf84c896JX1UC";
export const ALLIO_ROOT_FOLDER_NAME = "Allio";
export const ALLIO_ROOT_PARENT_DRIVE_ID = "0AITPG4IZnchwUk9PVA";

// Protocol Transcripts folder - canonical source for patient protocol transcripts
// https://drive.google.com/drive/folders/10BqHP7hXwBGskvoNePMuvFuTNspKy0ur?usp=sharing
export const PROTOCOL_TRANSCRIPTS_FOLDER_ID = "10BqHP7hXwBGskvoNePMuvFuTNspKy0ur";

const EXTERNAL_LINKS_FILE = path.join(process.cwd(), 'data', 'external-folder-links.json');

const SEED_EXTERNAL_FOLDER_LINKS: Record<string, { folderId: string; label: string }[]> = {
  CHIRO: [{ folderId: '1vUOmOHvweQkOXN46Hxbbx1OM8PKk24TB', label: 'Chiro Books' }],
};

let externalFolderLinksCache: Record<string, { folderId: string; label: string }[]> | null = null;

function loadExternalFolderLinks(): Record<string, { folderId: string; label: string }[]> {
  if (externalFolderLinksCache) return externalFolderLinksCache;
  try {
    if (fs.existsSync(EXTERNAL_LINKS_FILE)) {
      const data = JSON.parse(fs.readFileSync(EXTERNAL_LINKS_FILE, 'utf-8'));
      externalFolderLinksCache = data;
      return data;
    }
  } catch (err) {
    logger.error('Error loading external folder links', { source: 'drive', error: err instanceof Error ? err.message : String(err) });
  }
  externalFolderLinksCache = JSON.parse(JSON.stringify(SEED_EXTERNAL_FOLDER_LINKS));
  saveExternalFolderLinks(externalFolderLinksCache!);
  return externalFolderLinksCache!;
}

function saveExternalFolderLinks(links: Record<string, { folderId: string; label: string }[]>): void {
  try {
    const dir = path.dirname(EXTERNAL_LINKS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(EXTERNAL_LINKS_FILE, JSON.stringify(links, null, 2));
    externalFolderLinksCache = links;
  } catch (err) {
    logger.error('Error saving external folder links', { source: 'drive', error: err instanceof Error ? err.message : String(err) });
  }
}

export function getExternalFolderLinks(): Record<string, { folderId: string; label: string }[]> {
  return loadExternalFolderLinks();
}

export function getExternalFoldersForAgent(agentName: string): { folderId: string; label: string }[] {
  const all = getExternalFolderLinks();
  return all[agentName.toUpperCase()] || [];
}

export function addExternalFolderLink(agentName: string, folderId: string, label: string): void {
  const links = loadExternalFolderLinks();
  const key = agentName.toUpperCase();
  if (!links[key]) links[key] = [];
  if (!links[key].some(f => f.folderId === folderId)) {
    links[key].push({ folderId, label });
    saveExternalFolderLinks(links);
  }
}

export function removeExternalFolderLink(agentName: string, folderId: string): boolean {
  const links = loadExternalFolderLinks();
  const key = agentName.toUpperCase();
  if (!links[key]) return false;
  const before = links[key].length;
  links[key] = links[key].filter(f => f.folderId !== folderId);
  const after = links[key].length;
  if (after === 0) delete links[key];
  if (after < before) {
    saveExternalFolderLinks(links);
    return true;
  }
  return false;
}

export async function getUncachableGoogleDriveClient() {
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
  return google.drive({ version: 'v3', auth: oauth2Client });
}

async function withDriveProtection<T>(fn: () => Promise<T>): Promise<T> {
  await outboundLimiters.googledrive.consume();
  return circuitBreakers.googledrive.call(fn);
}

export async function checkDriveConnection(): Promise<{ connected: boolean; email?: string }> {
  try {
    const drive = await getUncachableGoogleDriveClient();
    const about = await withDriveProtection(() =>
      drive.about.get({ fields: 'user' })
    );
    return {
      connected: true,
      email: about.data.user?.emailAddress || undefined
    };
  } catch (error) {
    logger.error('Drive connection check failed', { source: 'drive', error: error instanceof Error ? error.message : String(error) });
    return { connected: false };
  }
}

export async function findAllioFolder(): Promise<{ id: string; name: string } | null> {
  await outboundLimiters.googledrive.consume();
  // ALWAYS return the single canonical Allio root — never search or create.
  return {
    id: ALLIO_ROOT_FOLDER_ID,
    name: ALLIO_ROOT_FOLDER_NAME,
  };
}

export async function createAllioFolder(): Promise<{ id: string; name: string }> {
  await outboundLimiters.googledrive.consume();
  // NEVER create new Allio folders — always return the canonical root.
  logger.warn('createAllioFolder called - returning canonical Allio root instead of creating new one', { source: 'drive' });
  return {
    id: ALLIO_ROOT_FOLDER_ID,
    name: ALLIO_ROOT_FOLDER_NAME,
  };
}

/**
 * Boot-time guardrail. Verifies the configured Allio root exists, is not trashed,
 * is named "Allio", and lives under the expected shared drive. If any check fails,
 * returns { ok: false, ... } so the caller can refuse to start background loops
 * that would otherwise scribble on the wrong folder. Safe to call repeatedly.
 */
export async function verifyAllioRoot(): Promise<{ ok: boolean; id: string; name?: string; parents?: string[]; reason?: string }> {
  try {
    const drive = await getUncachableGoogleDriveClient();
    const meta = await withDriveProtection(() => drive.files.get({
      fileId: ALLIO_ROOT_FOLDER_ID,
      fields: 'id, name, mimeType, trashed, parents',
      supportsAllDrives: true,
    }));
    const d: any = meta.data;
    if (d.trashed) return { ok: false, id: ALLIO_ROOT_FOLDER_ID, name: d.name, parents: d.parents, reason: 'folder is trashed' };
    if (d.mimeType !== 'application/vnd.google-apps.folder') return { ok: false, id: ALLIO_ROOT_FOLDER_ID, name: d.name, parents: d.parents, reason: 'id does not resolve to a folder' };
    if (d.name !== ALLIO_ROOT_FOLDER_NAME) return { ok: false, id: ALLIO_ROOT_FOLDER_ID, name: d.name, parents: d.parents, reason: `folder name is "${d.name}", expected "${ALLIO_ROOT_FOLDER_NAME}"` };
    if (!Array.isArray(d.parents) || d.parents[0] !== ALLIO_ROOT_PARENT_DRIVE_ID) return { ok: false, id: ALLIO_ROOT_FOLDER_ID, name: d.name, parents: d.parents, reason: `parent is "${d.parents?.[0]}", expected shared drive "${ALLIO_ROOT_PARENT_DRIVE_ID}"` };
    return { ok: true, id: ALLIO_ROOT_FOLDER_ID, name: d.name, parents: d.parents };
  } catch (err) {
    return { ok: false, id: ALLIO_ROOT_FOLDER_ID, reason: err instanceof Error ? err.message : String(err) };
  }
}

export async function createSubfolder(parentId: string, folderName: string): Promise<{ id: string; name: string }> {
  await outboundLimiters.googledrive.consume();
  try {
    const drive = await getUncachableGoogleDriveClient();

    // FIRST: Check if folder already exists to prevent duplicates
    const existingFolderId = await findFolderByName(parentId, folderName);
    if (existingFolderId) {
      logger.debug(`[Drive] Subfolder "${folderName}" already exists`, { source: 'drive', folderName });
      return {
        id: existingFolderId,
        name: folderName
      };
    }

    // Only create if it doesn't exist
    logger.debug(`Creating new Drive subfolder`, { source: 'drive', folderName });
    const fileMetadata = {
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId]
    };
    const file = await drive.files.create({
      requestBody: fileMetadata,
      fields: 'id, name'
    });
    return {
      id: file.data.id!,
      name: file.data.name!
    };
  } catch (error) {
    logger.error(`Error creating subfolder`, { source: 'drive', folderName, error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

export async function listFolderContents(folderId: string): Promise<Array<{
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  thumbnailLink?: string;
  createdTime?: string;
  modifiedTime?: string;
  size?: string;
}>> {
  await outboundLimiters.googledrive.consume();
  try {
    const drive = await getUncachableGoogleDriveClient();

    // Allio lives in a Shared Drive (parent prefix '0A'). Without
    // supportsAllDrives + includeItemsFromAllDrives the API returns
    // a partial list — that was the root cause of the auto-implementer
    // health check reporting 16/47 agent folders when ~36 exist, and
    // of HERMES re-running "provision missing folders" tasks for
    // folders that already existed.
    // Also paginate — Support division alone can exceed pageSize.
    const all: any[] = [];
    let pageToken: string | undefined;
    do {
      const response: any = await drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: 'nextPageToken, files(id, name, mimeType, webViewLink, thumbnailLink, createdTime, modifiedTime, size)',
        orderBy: 'modifiedTime desc',
        pageSize: 1000,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        corpora: 'allDrives',
        pageToken,
      });
      all.push(...(response.data.files || []));
      pageToken = response.data.nextPageToken || undefined;
    } while (pageToken);

    return all.map((file: any) => ({
      id: file.id!,
      name: file.name!,
      mimeType: file.mimeType!,
      webViewLink: file.webViewLink || undefined,
      thumbnailLink: file.thumbnailLink || undefined,
      createdTime: file.createdTime || undefined,
      modifiedTime: file.modifiedTime || undefined,
      size: file.size || undefined
    }));
  } catch (error) {
    logger.error('Error listing folder contents', { source: 'drive', error: error instanceof Error ? error.message : String(error) });
    return [];
  }
}

export async function getAllioStructure(): Promise<{
  allio: { id: string; name: string } | null;
  subfolders: Array<{ id: string; name: string; files: Array<any> }>;
}> {
  try {
    const allioFolder = await findAllioFolder();

    if (!allioFolder) {
      throw new Error('ALLIO folder not found - cannot create structure');
    }

    const contents = await listFolderContents(allioFolder.id);
    const subfolders: Array<{ id: string; name: string; files: Array<any> }> = [];

    for (const item of contents) {
      if (item.mimeType === 'application/vnd.google-apps.folder') {
        const files = await listFolderContents(item.id);
        subfolders.push({
          id: item.id,
          name: item.name,
          files: files.filter(f => f.mimeType !== 'application/vnd.google-apps.folder')
        });
      }
    }

    const rootFiles = contents.filter(f => f.mimeType !== 'application/vnd.google-apps.folder');
    if (rootFiles.length > 0) {
      subfolders.unshift({
        id: allioFolder.id,
        name: 'Root',
        files: rootFiles
      });
    }

    return {
      allio: allioFolder,
      subfolders
    };
  } catch (error) {
    logger.error('Error getting Allio structure', { source: 'drive', error: error instanceof Error ? error.message : String(error) });
    return { allio: null, subfolders: [] };
  }
}

export async function getDivisionStructure(divisionName: string): Promise<{
  allio: { id: string; name: string } | null;
  subfolders: Array<{ id: string; name: string; files: Array<any> }>;
}> {
  try {
    const allioFolder = await findAllioFolder();
    if (!allioFolder) {
      throw new Error('ALLIO folder not found');
    }

    const divisionsFolderId = await findFolderByName(allioFolder.id, '02_DIVISIONS');
    if (!divisionsFolderId) return { allio: allioFolder, subfolders: [] };

    const divisionFolderId = await findFolderByName(divisionsFolderId, divisionName);
    if (!divisionFolderId) return { allio: allioFolder, subfolders: [] };

    // Get the agents within the division
    const agents = await listFolderContents(divisionFolderId);
    const subfolders: Array<{ id: string; name: string; files: Array<any> }> = [];

    for (const agent of agents) {
      if (agent.mimeType === 'application/vnd.google-apps.folder') {
        const agentContents = await listFolderContents(agent.id);
        const outputFolder = agentContents.find(f => f.name === 'output' && f.mimeType === 'application/vnd.google-apps.folder');

        if (outputFolder) {
          // Flatten all files inside output/ (handling nested date folders)
          const dateFolders = await listFolderContents(outputFolder.id);
          const allAgentFiles = [];
          for (const item of dateFolders) {
            if (item.mimeType === 'application/vnd.google-apps.folder') {
              const files = await listFolderContents(item.id);
              allAgentFiles.push(...files.filter(f => f.mimeType !== 'application/vnd.google-apps.folder'));
            } else {
              // Push direct files just in case
              allAgentFiles.push(item);
            }
          }

          if (allAgentFiles.length > 0) {
            subfolders.push({
              id: outputFolder.id,
              name: `${agent.name} Output`,
              files: allAgentFiles.sort((a, b) => {
                const dateA = a.createdTime || a.modifiedTime || '';
                const dateB = b.createdTime || b.modifiedTime || '';
                return dateB.localeCompare(dateA);
              })
            });
          }
        }
      }
    }

    return { allio: allioFolder, subfolders };
  } catch (error) {
    logger.error(`Error getting drive structure`, { source: 'drive', divisionName, error: error instanceof Error ? error.message : String(error) });
    return { allio: null, subfolders: [] };
  }
}

export async function getMarketingStructure() {
  return getDivisionStructure('Marketing');
}

export async function getAllDivisionsStructure(): Promise<{
  allio: { id: string; name: string } | null;
  divisions: Record<string, Array<{ id: string; name: string; files: Array<any> }>>;
}> {
  try {
    const allioFolder = await findAllioFolder();
    if (!allioFolder) {
      throw new Error('ALLIO folder not found');
    }

    const divisionsFolderId = await findFolderByName(allioFolder.id, '02_DIVISIONS');
    if (!divisionsFolderId) return { allio: allioFolder, divisions: {} };

    const divisionFolders = await listFolderContents(divisionsFolderId);
    const divisions: Record<string, Array<{ id: string; name: string; files: Array<any> }>> = {};

    for (const divFolder of divisionFolders) {
      if (divFolder.mimeType === 'application/vnd.google-apps.folder') {
        const agents = await listFolderContents(divFolder.id);
        const subfolders: Array<{ id: string; name: string; files: Array<any> }> = [];

        for (const agent of agents) {
          if (agent.mimeType === 'application/vnd.google-apps.folder') {
            const agentContents = await listFolderContents(agent.id);
            const outputFolder = agentContents.find(f => f.name === 'output' && f.mimeType === 'application/vnd.google-apps.folder');

            if (outputFolder) {
              const dateFolders = await listFolderContents(outputFolder.id);
              const allAgentFiles = [];
              for (const item of dateFolders) {
                if (item.mimeType === 'application/vnd.google-apps.folder') {
                  const files = await listFolderContents(item.id);
                  allAgentFiles.push(...files.filter(f => f.mimeType !== 'application/vnd.google-apps.folder'));
                } else {
                  allAgentFiles.push(item);
                }
              }

              if (allAgentFiles.length > 0) {
                subfolders.push({
                  id: outputFolder.id,
                  name: `${agent.name} Output`,
                  files: allAgentFiles.sort((a, b) => {
                    const dateA = a.createdTime || a.modifiedTime || '';
                    const dateB = b.createdTime || b.modifiedTime || '';
                    return dateB.localeCompare(dateA);
                  })
                });
              }
            }
          }
        }

        if (subfolders.length > 0) {
          divisions[divFolder.name] = subfolders;
        }
      }
    }

    return { allio: allioFolder, divisions };
  } catch (error) {
    logger.error('Error getting all divisions structure', { source: 'drive', error: error instanceof Error ? error.message : String(error) });
    return { allio: null, divisions: {} };
  }
}

export async function uploadTextDocument(
  folderId: string,
  fileName: string,
  content: string,
  mimeType: string = 'text/plain'
): Promise<{ id: string; webViewLink: string; webContentLink: string } | null> {
  await outboundLimiters.googledrive.consume();
  try {

    if (process.env.GOOGLE_REFRESH_TOKEN === 'dummy-local-token') {
      logger.error('Google Drive not configured, cannot upload file', { source: 'drive', fileName });
      return null;
    }

    const drive = await getUncachableGoogleDriveClient();

    const fileMetadata = {
      name: fileName,
      parents: [folderId],
      mimeType: 'application/vnd.google-apps.document'
    };

    const media = {
      mimeType: mimeType,
      body: content
    };

    const file = await drive.files.create({
      requestBody: fileMetadata,
      media: media,
      fields: 'id, webViewLink, webContentLink'
    });

    return {
      id: file.data.id!,
      webViewLink: file.data.webViewLink || '',
      webContentLink: file.data.webContentLink || ''
    };
  } catch (error) {
    logger.error('Error uploading document to Drive', { source: 'drive', error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export async function uploadPresentation(
  folderId: string,
  fileName: string,
  content: string,
  mimeType: string = 'text/plain'
): Promise<{ id: string; webViewLink: string; webContentLink: string } | null> {
  await outboundLimiters.googledrive.consume();
  try {
    if (process.env.GOOGLE_REFRESH_TOKEN === 'dummy-local-token') {
      logger.error('Google Drive not configured, cannot upload presentation', { source: 'drive', fileName });
      return null;
    }

    const drive = await getUncachableGoogleDriveClient();

    const fileMetadata = {
      name: fileName,
      parents: [folderId],
      mimeType: 'application/vnd.google-apps.presentation'
    };

    const media = {
      mimeType: mimeType,
      body: content
    };

    const file = await drive.files.create({
      requestBody: fileMetadata,
      media: media,
      fields: 'id, webViewLink, webContentLink'
    });

    return {
      id: file.data.id!,
      webViewLink: file.data.webViewLink || '',
      webContentLink: file.data.webContentLink || ''
    };
  } catch (error) {
    logger.error('Error uploading presentation to Drive', { source: 'drive', error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export async function findFolderByName(parentId: string, folderName: string): Promise<string | null> {
  await outboundLimiters.googledrive.consume();
  try {

    if (process.env.GOOGLE_REFRESH_TOKEN === 'dummy-local-token') {
      logger.error('Google Drive not configured, cannot search for folder', { source: 'drive', folderName });
      return null;
    }

    const drive = await getUncachableGoogleDriveClient();
    const response = await drive.files.list({
      q: `'${parentId}' in parents and name = '${folderName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: 'files(id)',
      spaces: 'drive'
    });

    if (response.data.files && response.data.files.length > 0) {
      return response.data.files[0].id!;
    }
    return null;
  } catch (error) {
    logger.error(`Error finding Drive folder`, { source: 'drive', folderName, error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export async function setupAgentFolders(allioFolderId: string): Promise<{
  success: boolean;
  folders: Array<{ agent: string; folderId: string }>;
}> {
  const agentFolders = [
    'PRISM - Videos',
    'FORGE - Production',
    'PIXEL - Design Assets',
    'AURORA - Frequency Research',
    'ATHENA - Communications',
    'HERMES - Drive Organization',
    'ATLAS - Financial Reports',
    'Legal - Contracts & Agreements',
    'Member Content',
    'Brand Assets'
  ];

  const createdFolders: Array<{ agent: string; folderId: string }> = [];

  try {
    const existingContents = await listFolderContents(allioFolderId);
    const existingFolderNames = new Set(
      existingContents
        .filter(f => f.mimeType === 'application/vnd.google-apps.folder')
        .map(f => f.name)
    );

    for (const folderName of agentFolders) {
      if (!existingFolderNames.has(folderName)) {
        const folder = await createSubfolder(allioFolderId, folderName);
        createdFolders.push({ agent: folderName, folderId: folder.id });
      } else {
        const existing = existingContents.find(f => f.name === folderName);
        if (existing) {
          createdFolders.push({ agent: folderName, folderId: existing.id });
        }
      }
    }

    return { success: true, folders: createdFolders };
  } catch (error) {
    logger.error('Error setting up agent folders', { source: 'drive', error: error instanceof Error ? error.message : String(error) });
    return { success: false, folders: createdFolders };
  }
}

export async function uploadFileFromPath(
  folderId: string,
  filePath: string,
  fileName?: string
): Promise<{ id: string; name: string; webViewLink: string } | null> {
  await outboundLimiters.googledrive.consume();
  try {
    const actualFileName = fileName || path.basename(filePath);


    if (process.env.GOOGLE_REFRESH_TOKEN === 'dummy-local-token') {
      logger.error('Google Drive not configured, cannot upload file', { source: 'drive', fileName });
      return null;
    }

    const drive = await getUncachableGoogleDriveClient();

    const ext = path.extname(filePath).toLowerCase();
    let mimeType = 'application/octet-stream';
    if (ext === '.png') mimeType = 'image/png';
    else if (ext === '.jpg' || ext === '.jpeg') mimeType = 'image/jpeg';
    else if (ext === '.gif') mimeType = 'image/gif';
    else if (ext === '.webp') mimeType = 'image/webp';
    else if (ext === '.mp4') mimeType = 'video/mp4';
    else if (ext === '.webm') mimeType = 'video/webm';
    else if (ext === '.mov') mimeType = 'video/quicktime';
    else if (ext === '.pdf') mimeType = 'application/pdf';
    else if (ext === '.doc') mimeType = 'application/msword';
    else if (ext === '.docx') mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    else if (ext === '.pptx') mimeType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    else if (ext === '.xlsx') mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    const fileMetadata = {
      name: actualFileName,
      parents: [folderId]
    };

    const media = {
      mimeType: mimeType,
      body: fs.createReadStream(filePath)
    };

    const file = await drive.files.create({
      requestBody: fileMetadata,
      media: media,
      fields: 'id, name, webViewLink'
    });

    return {
      id: file.data.id!,
      name: file.data.name!,
      webViewLink: file.data.webViewLink || ''
    };
  } catch (error) {
    logger.error(`Error uploading file to Drive`, { source: 'drive', error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export async function uploadMarketingAssets(): Promise<{
  success: boolean;
  uploaded: Array<{ name: string; type: string; driveLink: string }>;
  errors: string[];
}> {
  const uploaded: Array<{ name: string; type: string; driveLink: string }> = [];
  const errors: string[] = [];

  try {
    let allioFolder = await findAllioFolder();
    if (!allioFolder) {
      allioFolder = await createAllioFolder();
    }

    await setupAgentFolders(allioFolder.id);

    const pixelFolderId = await findFolderByName(allioFolder.id, 'PIXEL - Design Assets');
    const prismFolderId = await findFolderByName(allioFolder.id, 'PRISM - Videos');

    if (!pixelFolderId || !prismFolderId) {
      errors.push('Could not find or create agent folders');
      return { success: false, uploaded, errors };
    }

    const imagesDir = 'attached_assets/generated_images';
    const videosDir = 'attached_assets/generated_videos';

    if (fs.existsSync(imagesDir)) {
      const images = fs.readdirSync(imagesDir).filter(f =>
        f.startsWith('allio') && (f.endsWith('.png') || f.endsWith('.jpg'))
      );

      for (const img of images) {
        const filePath = path.join(imagesDir, img);
        const result = await uploadFileFromPath(pixelFolderId, filePath);
        if (result) {
          uploaded.push({ name: img, type: 'image', driveLink: result.webViewLink });
        } else {
          errors.push(`Failed to upload ${img}`);
        }
      }
    }

    if (fs.existsSync(videosDir)) {
      const videos = fs.readdirSync(videosDir).filter(f =>
        f.startsWith('allio') && f.endsWith('.mp4')
      );

      for (const vid of videos) {
        const filePath = path.join(videosDir, vid);
        const result = await uploadFileFromPath(prismFolderId, filePath);
        if (result) {
          uploaded.push({ name: vid, type: 'video', driveLink: result.webViewLink });
        } else {
          errors.push(`Failed to upload ${vid}`);
        }
      }
    }

    return { success: true, uploaded, errors };
  } catch (error) {
    logger.error('Error uploading marketing assets', { source: 'drive', error: error instanceof Error ? error.message : String(error) });
    errors.push(`Upload failed: ${error}`);
    return { success: false, uploaded, errors };
  }
}

export async function uploadLegalDocuments(): Promise<{
  success: boolean;
  uploaded: Array<{ name: string; driveLink: string }>;
  errors: string[];
}> {
  const uploaded: Array<{ name: string; driveLink: string }> = [];
  const errors: string[] = [];

  try {
    let allioFolder = await findAllioFolder();
    if (!allioFolder) {
      allioFolder = await createAllioFolder();
    }

    await setupAgentFolders(allioFolder.id);

    const legalFolderId = await findFolderByName(allioFolder.id, 'Legal - Contracts & Agreements');

    if (!legalFolderId) {
      errors.push('Could not find or create Legal folder');
      return { success: false, uploaded, errors };
    }

    const legalDocsDir = 'docs/legal';

    if (fs.existsSync(legalDocsDir)) {
      const docs = fs.readdirSync(legalDocsDir).filter(f =>
        f.endsWith('.md') || f.endsWith('.pdf') || f.endsWith('.txt')
      );

      for (const doc of docs) {
        const filePath = path.join(legalDocsDir, doc);
        const content = fs.readFileSync(filePath, 'utf-8');
        const result = await uploadTextDocument(legalFolderId, doc, content, 'text/markdown');
        if (result) {
          uploaded.push({ name: doc, driveLink: result.webViewLink });
        } else {
          errors.push(`Failed to upload ${doc}`);
        }
      }
    }

    return { success: true, uploaded, errors };
  } catch (error) {
    logger.error('Error uploading legal documents', { source: 'drive', error: error instanceof Error ? error.message : String(error) });
    errors.push(`Upload failed: ${error}`);
    return { success: false, uploaded, errors };
  }
}

export async function uploadBloodAnalysisFile(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  patientId?: string,
  analysisType?: string
): Promise<{
  success: boolean;
  fileId?: string;
  webViewLink?: string;
  thumbnailLink?: string;
  error?: string;
}> {
  try {
    const drive = await getUncachableGoogleDriveClient();

    let allioFolder = await findAllioFolder();
    if (!allioFolder) {
      allioFolder = await createAllioFolder();
    }

    await setupAgentFolders(allioFolder.id);

    const memberContentId = await findFolderByName(allioFolder.id, 'Member Content');
    if (!memberContentId) {
      return { success: false, error: 'Could not find Member Content folder' };
    }

    let bloodAnalysisFolderId = await findFolderByName(memberContentId, 'Blood Analysis Uploads');
    if (!bloodAnalysisFolderId) {
      const newFolder = await createSubfolder(memberContentId, 'Blood Analysis Uploads');
      bloodAnalysisFolderId = newFolder.id;
    }

    // Create per-member subfolder for organized storage
    let memberFolderId = bloodAnalysisFolderId;
    if (patientId) {
      const memberFolderName = `member_${patientId}`;
      const existingMemberFolder = await findFolderByName(bloodAnalysisFolderId, memberFolderName);
      if (existingMemberFolder) {
        memberFolderId = existingMemberFolder;
      } else {
        const newMemberFolder = await createSubfolder(bloodAnalysisFolderId, memberFolderName);
        memberFolderId = newMemberFolder.id;
      }
    }

    const timestamp = new Date().toISOString().slice(0, 10);
    const sanitizedFileName = `${timestamp}_${analysisType || 'lab-report'}_${fileName}`;

    const { Readable } = await import('stream');
    const bufferStream = Readable.from(buffer);

    const fileMetadata = {
      name: sanitizedFileName,
      parents: [memberFolderId],
      description: `Bloodwork lab report: ${analysisType || 'lab-report'} for member ${patientId || 'unknown'}`
    };

    const media = {
      mimeType: mimeType,
      body: bufferStream
    };

    const file = await drive.files.create({
      requestBody: fileMetadata,
      media: media,
      fields: 'id, name, webViewLink, thumbnailLink'
    });

    return {
      success: true,
      fileId: file.data.id || undefined,
      webViewLink: file.data.webViewLink || undefined,
      thumbnailLink: file.data.thumbnailLink || undefined
    };
  } catch (error: any) {
    logger.error('Error uploading blood analysis file', { source: 'drive', error: error instanceof Error ? error.message : String(error) });
    return { success: false, error: error.message || 'Upload failed' };
  }
}

export async function uploadXrayFile(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  patientId?: string
): Promise<{
  success: boolean;
  fileId?: string;
  webViewLink?: string;
  error?: string;
}> {
  try {
    const drive = await getUncachableGoogleDriveClient();

    let allioFolder = await findAllioFolder();
    if (!allioFolder) {
      allioFolder = await createAllioFolder();
    }

    await setupAgentFolders(allioFolder.id);

    const memberContentId = await findFolderByName(allioFolder.id, 'Member Content');
    if (!memberContentId) {
      return { success: false, error: 'Could not find Member Content folder' };
    }

    let xrayFolderId = await findFolderByName(memberContentId, 'X-Ray Uploads');
    if (!xrayFolderId) {
      const newFolder = await createSubfolder(memberContentId, 'X-Ray Uploads');
      xrayFolderId = newFolder.id;
    }

    const timestamp = new Date().toISOString().slice(0, 10);
    const sanitizedFileName = `${timestamp}_${patientId || 'unknown'}_xray_${fileName}`;

    const { Readable } = await import('stream');
    const bufferStream = Readable.from(buffer);

    const fileMetadata = {
      name: sanitizedFileName,
      parents: [xrayFolderId],
      description: `X-ray upload for patient ${patientId || 'unknown'}`
    };

    const media = {
      mimeType: mimeType,
      body: bufferStream
    };

    const file = await drive.files.create({
      requestBody: fileMetadata,
      media: media,
      fields: 'id, name, webViewLink'
    });

    return {
      success: true,
      fileId: file.data.id || undefined,
      webViewLink: file.data.webViewLink || undefined
    };
  } catch (error: any) {
    logger.error('Error uploading X-ray file:', { source: "drive" });
    return { success: false, error: error.message || 'Upload failed' };
  }
}

export async function uploadSkinAnalysisFile(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  patientId?: string
): Promise<{
  success: boolean;
  fileId?: string;
  webViewLink?: string;
  thumbnailLink?: string;
  error?: string;
}> {
  try {
    const drive = await getUncachableGoogleDriveClient();

    let allioFolder = await findAllioFolder();
    if (!allioFolder) {
      allioFolder = await createAllioFolder();
    }

    await setupAgentFolders(allioFolder.id);

    const memberContentId = await findFolderByName(allioFolder.id, 'Member Content');
    if (!memberContentId) {
      return { success: false, error: 'Could not find Member Content folder' };
    }

    let skinAnalysisFolderId = await findFolderByName(memberContentId, 'Skin Analysis Uploads');
    if (!skinAnalysisFolderId) {
      const newFolder = await createSubfolder(memberContentId, 'Skin Analysis Uploads');
      skinAnalysisFolderId = newFolder.id;
    }

    const timestamp = new Date().toISOString().slice(0, 10);
    const sanitizedFileName = `${timestamp}_${patientId || 'unknown'}_skin_${fileName}`;

    const { Readable } = await import('stream');
    const bufferStream = Readable.from(buffer);

    const fileMetadata = {
      name: sanitizedFileName,
      parents: [skinAnalysisFolderId],
      description: `Skin analysis upload for patient ${patientId || 'unknown'}`
    };

    const media = {
      mimeType: mimeType,
      body: bufferStream
    };

    const file = await drive.files.create({
      requestBody: fileMetadata,
      media: media,
      fields: 'id, name, webViewLink, thumbnailLink'
    });

    return {
      success: true,
      fileId: file.data.id || undefined,
      webViewLink: file.data.webViewLink || undefined,
      thumbnailLink: file.data.thumbnailLink || undefined
    };
  } catch (error: any) {
    logger.error('Error uploading skin analysis file:', { source: "drive" });
    return { success: false, error: error.message || 'Upload failed' };
  }
}

export async function createBakerFilesFolder(): Promise<{
  success: boolean;
  folderId?: string;
  error?: string;
}> {
  try {
    const drive = await getUncachableGoogleDriveClient();

    let allioFolder = await findAllioFolder();
    if (!allioFolder) {
      allioFolder = await createAllioFolder();
    }

    await setupAgentFolders(allioFolder.id);

    const memberContentId = await findFolderByName(allioFolder.id, 'Member Content');
    if (!memberContentId) {
      return { success: false, error: 'Could not find Member Content folder' };
    }

    let bakerFolderId = await findFolderByName(memberContentId, 'Baker Files');
    if (!bakerFolderId) {
      const newFolder = await createSubfolder(memberContentId, 'Baker Files');
      bakerFolderId = newFolder.id;
      logger.debug('[Drive] Created Baker Files folder:', { source: "drive" });
    }

    return { success: true, folderId: bakerFolderId };
  } catch (error: any) {
    logger.error('Error creating Baker Files folder:', { source: "drive" });
    return { success: false, error: error.message || 'Failed to create folder' };
  }
}

export async function uploadToBakerFiles(
  localFilePath: string,
  fileName?: string
): Promise<{
  success: boolean;
  fileId?: string;
  webViewLink?: string;
  error?: string;
}> {
  try {
    const bakerResult = await createBakerFilesFolder();
    if (!bakerResult.success || !bakerResult.folderId) {
      return { success: false, error: bakerResult.error || 'Could not access Baker Files folder' };
    }

    const result = await uploadFileFromPath(bakerResult.folderId, localFilePath, fileName);
    if (!result) {
      return { success: false, error: 'File upload failed' };
    }

    return {
      success: true,
      fileId: result.id,
      webViewLink: result.webViewLink
    };
  } catch (error: any) {
    logger.error('Error uploading to Baker Files:', { source: "drive" });
    return { success: false, error: error.message || 'Upload failed' };
  }
}

export async function getBloodAnalysisUploads(): Promise<Array<{
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  thumbnailLink?: string;
  createdTime?: string;
  description?: string;
}>> {
  try {
    const drive = await getUncachableGoogleDriveClient();

    let allioFolder = await findAllioFolder();
    if (!allioFolder) {
      return [];
    }

    const memberContentId = await findFolderByName(allioFolder.id, 'Member Content');
    if (!memberContentId) {
      return [];
    }

    const bloodAnalysisFolderId = await findFolderByName(memberContentId, 'Blood Analysis Uploads');
    if (!bloodAnalysisFolderId) {
      return [];
    }

    const response = await drive.files.list({
      q: `'${bloodAnalysisFolderId}' in parents and trashed = false`,
      fields: 'files(id, name, mimeType, webViewLink, thumbnailLink, createdTime, description)',
      orderBy: 'createdTime desc',
      pageSize: 100
    });

    return (response.data.files || []).map(file => ({
      id: file.id!,
      name: file.name!,
      mimeType: file.mimeType!,
      webViewLink: file.webViewLink || undefined,
      thumbnailLink: file.thumbnailLink || undefined,
      createdTime: file.createdTime || undefined,
      description: file.description || undefined
    }));
  } catch (error) {
    logger.error('Error getting blood analysis uploads:', { source: "drive" });
    return [];
  }
}

export async function uploadVideoToMarketing(
  videoPath: string,
  title: string
): Promise<{ success: boolean; driveLink?: string; fileId?: string; error?: string }> {
  try {
    const allioFolder = await findAllioFolder();
    if (!allioFolder) {
      return { success: false, error: 'ALLIO folder not found' };
    }

    // Use proper structure: 02_DIVISIONS/Marketing/PRISM/output/{date}/
    let divisionsFolder = await findFolderByName(allioFolder.id, '02_DIVISIONS');
    if (!divisionsFolder) {
      const newFolder = await createSubfolder(allioFolder.id, '02_DIVISIONS');
      divisionsFolder = newFolder.id;
    }

    let marketingFolder = await findFolderByName(divisionsFolder, 'Marketing');
    if (!marketingFolder) {
      const newFolder = await createSubfolder(divisionsFolder, 'Marketing');
      marketingFolder = newFolder.id;
    }

    let prismFolder = await findFolderByName(marketingFolder, 'PRISM');
    if (!prismFolder) {
      const newFolder = await createSubfolder(marketingFolder, 'PRISM');
      prismFolder = newFolder.id;
    }

    let outputFolder = await findFolderByName(prismFolder, 'output');
    if (!outputFolder) {
      const newFolder = await createSubfolder(prismFolder, 'output');
      outputFolder = newFolder.id;
    }

    // Get today's date folder
    const today = new Date().toISOString().slice(0, 10);
    let dateFolder = await findFolderByName(outputFolder, today);
    if (!dateFolder) {
      const newFolder = await createSubfolder(outputFolder, today);
      dateFolder = newFolder.id;
    }

    const fileName = `PRISM_${title.replace(/[^a-zA-Z0-9]/g, '_')}_${Date.now()}.mp4`;
    const result = await uploadFileFromPath(dateFolder, videoPath, fileName);

    if (result) {
      logger.debug(`[Drive] Video uploaded to 02_DIVISIONS/Marketing/PRISM/output/${today}: ${result.webViewLink}`, { source: 'drive' });
      return {
        success: true,
        driveLink: result.webViewLink,
        fileId: result.id
      };
    } else {
      return { success: false, error: 'Upload failed' };
    }
  } catch (error: any) {
    logger.error('Error uploading video to Marketing:', { source: "drive" });
    return { success: false, error: error.message };
  }
}

export async function scanForBackgroundMusic(): Promise<Array<{
  id: string;
  name: string;
  webContentLink?: string;
}>> {
  try {
    const allioFolder = await findAllioFolder();
    if (!allioFolder) return [];

    const forgeFolderId = await findFolderByName(allioFolder.id, 'FORGE - Production');
    if (!forgeFolderId) {
      logger.debug('[Drive] FORGE folder not found', { source: 'drive' });
      return [];
    }

    const contents = await listFolderContents(forgeFolderId);
    const audioExts = ['.mp3', '.wav', '.aac', '.m4a', '.ogg', '.flac'];

    const musicFiles = contents.filter(file => {
      const ext = path.extname(file.name).toLowerCase();
      return audioExts.includes(ext);
    });

    logger.debug(`[Drive] Found ${musicFiles.length} audio files in FORGE folder`, { source: 'drive' });

    const drive = await getUncachableGoogleDriveClient();
    const results: Array<{ id: string; name: string; webContentLink?: string }> = [];

    for (const file of musicFiles) {
      const fileData = await drive.files.get({
        fileId: file.id,
        fields: 'id, name, webContentLink'
      });
      results.push({
        id: fileData.data.id!,
        name: fileData.data.name!,
        webContentLink: fileData.data.webContentLink || undefined
      });
    }

    return results;
  } catch (error) {
    logger.error('[Drive] Error scanning for music:', { source: "drive" });
    return [];
  }
}

// Google Docs Editors → safe export MIME mapping. `files.get(alt: 'media')`
// rejects native Google Docs/Sheets/Slides files with the error
// "Only files with binary content can be downloaded. Use Export with Docs Editors files."
// so we have to use `files.export` for those types.
const GOOGLE_DOCS_EXPORT_MIME: Record<string, string> = {
  'application/vnd.google-apps.document': 'application/pdf',
  'application/vnd.google-apps.spreadsheet': 'application/pdf',
  'application/vnd.google-apps.presentation': 'application/pdf',
  'application/vnd.google-apps.drawing': 'application/pdf',
  'application/vnd.google-apps.script': 'application/vnd.google-apps.script+json',
};

export function isGoogleNativeMime(mimeType: string | null | undefined): boolean {
  return !!mimeType && mimeType.startsWith('application/vnd.google-apps');
}

export async function downloadFileById(
  fileId: string,
  outputPath: string
): Promise<boolean> {
  try {
    const drive = await getUncachableGoogleDriveClient();

    // Look up the mimeType so we know whether to export (Google Docs Editors)
    // or download raw media.
    let mimeType: string | undefined;
    try {
      const meta = await drive.files.get({ fileId, fields: 'mimeType' });
      mimeType = meta.data.mimeType || undefined;
    } catch {
      // ignore; fall through and try alt:media
    }

    // For *any* Google native (Docs Editors) MIME, never use alt=media —
    // the API rejects it. Use a known export type if we have one, otherwise
    // fall back to PDF, which Drive supports for every Editors type.
    const exportMime = mimeType
      ? GOOGLE_DOCS_EXPORT_MIME[mimeType] ?? (isGoogleNativeMime(mimeType) ? 'application/pdf' : undefined)
      : undefined;

    const response = exportMime
      ? await drive.files.export({ fileId, mimeType: exportMime }, { responseType: 'stream' })
      : await drive.files.get({ fileId, alt: 'media' }, { responseType: 'stream' });

    const { Readable } = await import('stream');
    const stream = response.data as unknown as InstanceType<typeof Readable>;
    const hasPipe = (s: unknown): s is { pipe: (...args: unknown[]) => unknown } =>
      typeof s === 'object' && s !== null && typeof (s as { pipe?: unknown }).pipe === 'function';
    if (!hasPipe(stream)) {
      throw new Error('Drive download did not return a readable stream');
    }

    const dest = fs.createWriteStream(outputPath);

    return new Promise((resolve, reject) => {
      stream
        .on('end', () => {
          logger.debug(`[Drive] Downloaded file to ${outputPath}`, { source: 'drive' });
          resolve(true);
        })
        .on('error', (err: Error) => {
          logger.error('[Drive] Download error:', { source: "drive" });
          reject(err);
        })
        .pipe(dest);
    });
  } catch (error) {
    logger.error(`[Drive] Error downloading file ${fileId}:`, { source: "drive" });
    return false;
  }
}

export async function uploadAudioToAgentFolder(
  audioPath: string,
  agentFolder: string,
  fileName: string
): Promise<{ success: boolean; driveLink?: string; fileId?: string; error?: string }> {
  try {
    let allioFolder = await findAllioFolder();
    if (!allioFolder) {
      allioFolder = await createAllioFolder();
    }

    await setupAgentFolders(allioFolder.id);

    const folderId = await findFolderByName(allioFolder.id, agentFolder);
    if (!folderId) {
      return { success: false, error: `Could not find ${agentFolder} folder` };
    }

    const result = await uploadFileFromPath(folderId, audioPath, fileName);

    if (result) {
      logger.debug(`[Drive] Audio uploaded to ${agentFolder}: ${result.webViewLink}`, { source: 'drive' });
      return {
        success: true,
        driveLink: result.webViewLink,
        fileId: result.id
      };
    } else {
      return { success: false, error: 'Upload failed' };
    }
  } catch (error: any) {
    logger.error(`Error uploading audio to ${agentFolder}:`, { source: "drive" });
    return { success: false, error: error.message };
  }
}

export async function searchDriveLibrary(query: string, agentName?: string): Promise<Array<{
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
}>> {
  try {
    const drive = await getUncachableGoogleDriveClient();
    const sanitizedQuery = query.replace(/'/g, "\\'");

    const agentFolderIds: string[] = [];
    if (agentName) {
      const externalFolders = getExternalFoldersForAgent(agentName);
      for (const ef of externalFolders) {
        agentFolderIds.push(ef.folderId);
      }
      try {
        const librariesId = await getOrCreateAgentLibrariesFolder();
        const uploadFolderId = await findFolderByName(librariesId, agentName);
        if (uploadFolderId) agentFolderIds.push(uploadFolderId);
      } catch {}
    }

    if (agentFolderIds.length > 0) {
      const parentClauses = agentFolderIds.map(id => `'${id}' in parents`).join(' or ');
      const agentResponse = await drive.files.list({
        q: `(${parentClauses}) and (fullText contains '${sanitizedQuery}' or name contains '${sanitizedQuery}') and trashed = false`,
        fields: 'files(id, name, mimeType, webViewLink)',
        orderBy: 'modifiedTime desc',
        pageSize: 15
      });
      const agentResults = (agentResponse.data.files || []).map(file => ({
        id: file.id!,
        name: file.name!,
        mimeType: file.mimeType!,
        webViewLink: file.webViewLink || undefined
      }));

      if (agentResults.length >= 5) return agentResults;

      const seenIds = new Set(agentResults.map(f => f.id));
      const globalResponse = await drive.files.list({
        q: `(fullText contains '${sanitizedQuery}' or name contains '${sanitizedQuery}') and trashed = false`,
        fields: 'files(id, name, mimeType, webViewLink)',
        orderBy: 'modifiedTime desc',
        pageSize: 25
      });
      const globalResults = (globalResponse.data.files || [])
        .filter(f => !seenIds.has(f.id!))
        .map(file => ({
          id: file.id!,
          name: file.name!,
          mimeType: file.mimeType!,
          webViewLink: file.webViewLink || undefined
        }));

      return [...agentResults, ...globalResults].slice(0, 25);
    }

    const response = await drive.files.list({
      q: `(fullText contains '${sanitizedQuery}' or name contains '${sanitizedQuery}') and trashed = false`,
      fields: 'files(id, name, mimeType, webViewLink)',
      orderBy: 'modifiedTime desc',
      pageSize: 25
    });

    return (response.data.files || []).map(file => ({
      id: file.id!,
      name: file.name!,
      mimeType: file.mimeType!,
      webViewLink: file.webViewLink || undefined
    }));
  } catch (error) {
    logger.error('[Drive] Error searching library:', { source: "drive" });
    return [];
  }
}

export async function searchDriveLibraryScoped(
  query: string,
  agentId?: string
): Promise<Array<{
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  folderContext: string;
}>> {
  try {
    const drive = await getUncachableGoogleDriveClient();

    const SYSTEM_LIBRARY_ID = '1G1oo3_6GhnLZL9dCRS3ghQXep3Zn1Ez6';
    const CHIRO_LIBRARY_ID = '1vUOmOHvweQkOXN46Hxbbx1OM8PKk24TB';

    const folderIds: Array<{ id: string; context: string }> = [
      { id: SYSTEM_LIBRARY_ID, context: 'System Library' },
    ];

    if (agentId === 'chiro' || !agentId) {
      folderIds.push({ id: CHIRO_LIBRARY_ID, context: 'Chiro Books' });
    }

    if (agentId) {
      try {
        const agentName = agentId.toUpperCase().replace(/-/g, '_');
        const librariesId = await getOrCreateAgentLibrariesFolder();
        const agentFolderId = await findFolderByName(librariesId, agentName);
        if (agentFolderId) {
          folderIds.push({ id: agentFolderId, context: `${agentName} Library` });
        }
      } catch (e) {
        logger.error(`[Drive] Could not resolve agent library folder for ${agentId}:`, { source: "drive" });
      }
    }

    const escapedQuery = query.replace(/'/g, "\\'");
    const allResults: Array<{
      id: string;
      name: string;
      mimeType: string;
      webViewLink?: string;
      folderContext: string;
    }> = [];

    for (const folder of folderIds) {
      try {
        const response = await drive.files.list({
          q: `(fullText contains '${escapedQuery}' or name contains '${escapedQuery}') and trashed = false and '${folder.id}' in parents`,
          fields: 'files(id, name, mimeType, webViewLink)',
          orderBy: 'modifiedTime desc',
          pageSize: 10
        });

        for (const file of response.data.files || []) {
          allResults.push({
            id: file.id!,
            name: file.name!,
            mimeType: file.mimeType!,
            webViewLink: file.webViewLink || undefined,
            folderContext: folder.context
          });
        }
      } catch (e) {
        logger.error(`[Drive] Error searching folder ${folder.context}:`, { source: "drive" });
      }
    }

    return allResults;
  } catch (error) {
    logger.error('[Drive] Error in scoped library search:', { source: "drive" });
    return [];
  }
}

export async function trashDriveFile(fileId: string): Promise<boolean> {
  try {
    const drive = await getUncachableGoogleDriveClient();
    await drive.files.update({
      fileId: fileId,
      requestBody: { trashed: true }
    });
    logger.debug(`[Drive] Trashed file ${fileId}`, { source: 'drive' });
    return true;
  } catch (error) {
    logger.error(`[Drive] Error trashing file ${fileId}:`, { source: "drive" });
    return false;
  }
}

export async function deleteDriveFile(fileId: string): Promise<boolean> {
  try {
    const drive = await getUncachableGoogleDriveClient();
    await drive.files.delete({ fileId });
    logger.debug(`[Drive] Permanently deleted file ${fileId}`, { source: 'drive' });
    return true;
  } catch (error) {
    logger.error(`[Drive] Error deleting file ${fileId}:`, { source: "drive" });
    return false;
  }
}

export async function getOrCreateAgentLibrariesFolder(): Promise<string> {
  const allioFolder = await findAllioFolder();
  if (!allioFolder) throw new Error('ALLIO folder not found');

  let librariesId = await findFolderByName(allioFolder.id, 'Agent_Libraries');
  if (!librariesId) {
    const folder = await createSubfolder(allioFolder.id, 'Agent_Libraries');
    librariesId = folder.id;
    logger.debug('[Drive] Created Agent_Libraries folder:', { source: "drive" });
  }
  return librariesId;
}

export async function getOrCreateAgentLibraryFolder(agentName: string): Promise<string> {
  const librariesId = await getOrCreateAgentLibrariesFolder();
  let agentFolderId = await findFolderByName(librariesId, agentName);
  if (!agentFolderId) {
    const folder = await createSubfolder(librariesId, agentName);
    agentFolderId = folder.id;
    logger.debug(`[Drive] Created agent library folder for ${agentName}:`, { source: "drive" });
  }
  return agentFolderId;
}

export async function uploadToAgentLibrary(
  agentName: string,
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<{
  success: boolean;
  fileId?: string;
  name?: string;
  webViewLink?: string;
  size?: number;
  error?: string;
}> {
  try {
    const folderId = await getOrCreateAgentLibraryFolder(agentName);
    const drive = await getUncachableGoogleDriveClient();

    const { Readable } = await import('stream');
    const bufferStream = Readable.from(buffer);

    const file = await drive.files.create({
      requestBody: {
        name: fileName,
        parents: [folderId]
      },
      media: {
        mimeType,
        body: bufferStream
      },
      fields: 'id, name, webViewLink, size'
    });

    return {
      success: true,
      fileId: file.data.id || undefined,
      name: file.data.name || undefined,
      webViewLink: file.data.webViewLink || undefined,
      size: file.data.size ? parseInt(file.data.size) : buffer.length
    };
  } catch (error: any) {
    logger.error(`[Drive] Error uploading to agent library ${agentName}:`, { source: "drive" });
    return { success: false, error: error.message || 'Upload failed' };
  }
}

export async function listAgentLibraryFiles(agentName: string): Promise<Array<{
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime?: string;
  webViewLink?: string;
  source?: string;
}>> {
  try {
    const drive = await getUncachableGoogleDriveClient();
    const allFiles: Array<{
      id: string; name: string; mimeType: string;
      size?: string; createdTime?: string; webViewLink?: string; source?: string;
    }> = [];

    const librariesId = await getOrCreateAgentLibrariesFolder();
    const agentFolderId = await findFolderByName(librariesId, agentName);
    if (agentFolderId) {
      const response = await drive.files.list({
        q: `'${agentFolderId}' in parents and trashed = false`,
        fields: 'files(id, name, mimeType, size, createdTime, webViewLink)',
        orderBy: 'createdTime desc',
        pageSize: 200
      });
      for (const file of response.data.files || []) {
        allFiles.push({
          id: file.id!, name: file.name!, mimeType: file.mimeType!,
          size: file.size || undefined, createdTime: file.createdTime || undefined,
          webViewLink: file.webViewLink || undefined, source: 'uploaded'
        });
      }
    }

    const externalFolders = getExternalFoldersForAgent(agentName);
    for (const ef of externalFolders) {
      try {
        const response = await drive.files.list({
          q: `'${ef.folderId}' in parents and trashed = false`,
          fields: 'files(id, name, mimeType, size, createdTime, webViewLink)',
          orderBy: 'createdTime desc',
          pageSize: 200
        });
        for (const file of response.data.files || []) {
          if (!allFiles.some(f => f.id === file.id)) {
            allFiles.push({
              id: file.id!, name: file.name!, mimeType: file.mimeType!,
              size: file.size || undefined, createdTime: file.createdTime || undefined,
              webViewLink: file.webViewLink || undefined, source: ef.label
            });
          }
        }
      } catch (err) {
        logger.error(`[Drive] Error listing external folder ${ef.label} (${ef.folderId}) for ${agentName}:`, { source: "drive" });
      }
    }

    allFiles.sort((a, b) => {
      const dateA = a.createdTime ? new Date(a.createdTime).getTime() : 0;
      const dateB = b.createdTime ? new Date(b.createdTime).getTime() : 0;
      return dateB - dateA;
    });

    return allFiles;
  } catch (error) {
    logger.error(`[Drive] Error listing agent library for ${agentName}:`, { source: "drive" });
    return [];
  }
}

export async function verifyFileInAgentLibrary(fileId: string, agentName: string): Promise<boolean> {
  try {
    const librariesId = await getOrCreateAgentLibrariesFolder();
    const agentFolderId = await findFolderByName(librariesId, agentName);
    if (!agentFolderId) return false;

    const drive = await getUncachableGoogleDriveClient();
    const file = await drive.files.get({ fileId, fields: 'parents' });
    const parents = file.data.parents || [];
    return parents.includes(agentFolderId);
  } catch {
    return false;
  }
}

export async function deleteAgentLibraryFile(fileId: string, agentName: string): Promise<{ success: boolean; error?: string }> {
  const belongs = await verifyFileInAgentLibrary(fileId, agentName);
  if (!belongs) {
    return { success: false, error: 'File does not belong to this agent\'s library' };
  }
  const deleted = await trashDriveFile(fileId);
  return { success: deleted };
}

export async function createPatientProtocolsFolder(): Promise<{
  success: boolean;
  folderId?: string;
  error?: string;
}> {
  try {
    let allioFolder = await findAllioFolder();
    if (!allioFolder) {
      allioFolder = await createAllioFolder();
    }

    await setupAgentFolders(allioFolder.id);

    const memberContentId = await findFolderByName(allioFolder.id, 'Member Content');
    if (!memberContentId) {
      return { success: false, error: 'Could not find Member Content folder' };
    }

    let protocolsFolderId = await findFolderByName(memberContentId, 'Patient Protocols');
    if (!protocolsFolderId) {
      const newFolder = await createSubfolder(memberContentId, 'Patient Protocols');
      protocolsFolderId = newFolder.id;
      logger.debug('[Drive] Created Patient Protocols folder:', { source: "drive" });
    }

    return { success: true, folderId: protocolsFolderId };
  } catch (error: any) {
    logger.error('Error creating Patient Protocols folder:', { source: "drive" });
    return { success: false, error: error.message || 'Failed to create folder' };
  }
}

/**
 * Upload a protocol PDF to a specific, known Drive folder ID.
 * Use this when placing files in a member-specific subfolder.
 */
export async function uploadProtocolToFolder(
  pdfBuffer: Buffer,
  fileName: string,
  folderId: string,
  mimeType: string = 'application/pdf'
): Promise<{
  success: boolean;
  fileId?: string;
  webViewLink?: string;
  error?: string;
}> {
  try {
    if (process.env.GOOGLE_REFRESH_TOKEN === 'dummy-local-token') {
      console.error(`[Drive] ERROR: Google Drive not configured. Cannot upload "${fileName}".`);
      return { success: false, error: 'Google Drive not configured' };
    }

    const drive = await getUncachableGoogleDriveClient();
    const { Readable } = await import('stream');

    const file = await drive.files.create({
      requestBody: {
        name: fileName,
        parents: [folderId],
        mimeType,
      },
      media: {
        mimeType,
        body: Readable.from(pdfBuffer),
      },
      fields: 'id, name, webViewLink',
    });

    return {
      success: true,
      fileId: file.data.id || undefined,
      webViewLink: file.data.webViewLink || undefined,
    };
  } catch (error: any) {
    console.error(`Error uploading protocol to folder ${folderId}:`, error);
    return { success: false, error: error.message || 'Upload failed' };
  }
}

export async function uploadProtocolToDrive(
  pdfBuffer: Buffer,
  fileName: string,
  mimeType: string = 'application/pdf'
): Promise<{
  success: boolean;
  fileId?: string;
  webViewLink?: string;
  error?: string;
}> {
  try {
    const folderResult = await createPatientProtocolsFolder();
    if (!folderResult.success || !folderResult.folderId) {
      return { success: false, error: folderResult.error || 'Could not access Patient Protocols folder' };
    }

    const drive = await getUncachableGoogleDriveClient();
    const { Readable } = await import('stream');

    const file = await drive.files.create({
      requestBody: {
        name: fileName,
        parents: [folderResult.folderId],
        mimeType,
      },
      media: {
        mimeType,
        body: Readable.from(pdfBuffer),
      },
      fields: 'id, name, webViewLink',
    });

    return {
      success: true,
      fileId: file.data.id || undefined,
      webViewLink: file.data.webViewLink || undefined,
    };
  } catch (error: any) {
    logger.error('Error uploading protocol to Drive:', { source: "drive" });
    return { success: false, error: error.message || 'Upload failed' };
  }
}
