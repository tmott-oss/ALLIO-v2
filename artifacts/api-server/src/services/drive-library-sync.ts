import { db } from "../db";
import { libraryItems } from "@shared/schema";
import { eq, isNotNull, and } from "drizzle-orm";
import { getUncachableGoogleDriveClient } from "./drive";
import type { drive_v3 } from "googleapis";
import { triggerAsyncIngest } from "./rag-ingestion";

const LIBRARY_FOLDER_ID = "1s6EdFtZ7dZY7utr8J843CFxyAjuuwHPX";
const MAX_DEPTH = 8;

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .substring(0, 200);
}

function cleanTitle(filename: string): string {
  return filename
    .replace(/\.[^.]+$/, "")
    .replace(/\s*\(\s*PDFDrive\s*\)\s*/gi, "")
    .replace(/\s*\(\s*\d+\s*\)\s*/g, "")
    .replace(/\s*\[\s*PDFDrive\s*\]\s*/gi, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function contentTypeFromMime(mimeType: string): "article" | "document" | "video" | "audio" | "image" | "ebook" {
  const m = (mimeType || "").toLowerCase();
  if (m.includes("video")) return "video";
  if (m.includes("audio")) return "audio";
  if (m.includes("image")) return "image";
  if (m.includes("epub") || m.includes("mobi")) return "ebook";
  if (m === "application/pdf") return "document";
  if (m.includes("presentation") || m.includes("slides")) return "document";
  if (m.includes("spreadsheet") || m.includes("excel") || m === "text/csv") return "document";
  if (m.includes("document") || m.includes("word") || m === "text/plain" || m.includes("rtf")) return "document";
  return "document";
}

function formatFileSize(bytes: string | number | null | undefined): string {
  if (!bytes) return "";
  const num = typeof bytes === "number" ? bytes : parseInt(bytes, 10);
  if (isNaN(num)) return "";
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

interface WalkedFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  webViewLink?: string;
  thumbnailLink?: string;
  createdTime?: string;
  parentId: string;
  topCategoryName: string;
}

const FILE_FIELDS =
  "nextPageToken,files(id,name,mimeType,size,webViewLink,thumbnailLink,createdTime,shortcutDetails)";

/**
 * Recursively walk a Drive folder and return every file (resolving shortcuts).
 * `topCategoryName` is the immediate child folder of LIBRARY_FOLDER_ID — that's
 * what becomes the library category in the UI, regardless of how deep the file
 * actually lives. This was the bug: previously only top-level folders were
 * scanned, so 30 files nested 2-deep (Research/, Research documents/, etc.)
 * were invisible to the library page.
 */
async function walkFolder(
  drive: drive_v3.Drive,
  folderId: string,
  topCategoryName: string,
  depth: number,
  out: WalkedFile[],
  errors: string[],
): Promise<void> {
  if (depth > MAX_DEPTH) return;
  let pageToken: string | undefined;
  do {
    let resp;
    try {
      resp = await drive.files.list({
        q: `'${folderId}' in parents and trashed=false`,
        fields: FILE_FIELDS,
        pageSize: 100,
        pageToken,
      });
    } catch (err: any) {
      errors.push(`List "${topCategoryName}" depth=${depth}: ${err.message}`);
      return;
    }
    for (const f of resp.data.files || []) {
      if (!f.id || !f.name) continue;
      const mime = f.mimeType || "application/octet-stream";

      if (mime === "application/vnd.google-apps.folder") {
        await walkFolder(drive, f.id, topCategoryName, depth + 1, out, errors);
        continue;
      }

      // Resolve shortcuts: fetch the underlying target's metadata
      if (mime === "application/vnd.google-apps.shortcut") {
        const targetId = f.shortcutDetails?.targetId;
        const targetMime = f.shortcutDetails?.targetMimeType || "";
        if (!targetId) continue;
        if (targetMime === "application/vnd.google-apps.folder") {
          await walkFolder(drive, targetId, topCategoryName, depth + 1, out, errors);
          continue;
        }
        try {
          const meta = await drive.files.get({
            fileId: targetId,
            fields: "id,name,mimeType,size,webViewLink,thumbnailLink,createdTime",
          });
          const t = meta.data;
          if (t.id && t.name) {
            out.push({
              id: t.id,
              name: f.name, // keep the shortcut's display name
              mimeType: t.mimeType || targetMime || "application/octet-stream",
              size: t.size || undefined,
              webViewLink: t.webViewLink || undefined,
              thumbnailLink: t.thumbnailLink || undefined,
              createdTime: t.createdTime || undefined,
              parentId: folderId,
              topCategoryName,
            });
          }
        } catch (err: any) {
          errors.push(`Resolve shortcut "${f.name}": ${err.message}`);
        }
        continue;
      }

      out.push({
        id: f.id,
        name: f.name,
        mimeType: mime,
        size: f.size || undefined,
        webViewLink: f.webViewLink || undefined,
        thumbnailLink: f.thumbnailLink || undefined,
        createdTime: f.createdTime || undefined,
        parentId: folderId,
        topCategoryName,
      });
    }
    pageToken = resp.data.nextPageToken || undefined;
  } while (pageToken);
}

async function listSubfolders(drive: drive_v3.Drive, parentId: string) {
  const folders: { id: string; name: string }[] = [];
  let pageToken: string | undefined;
  do {
    const resp = await drive.files.list({
      q: `'${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
      fields: "nextPageToken,files(id,name)",
      pageSize: 100,
      orderBy: "name",
      pageToken,
    });
    for (const f of resp.data.files || []) {
      if (f.id && f.name) folders.push({ id: f.id, name: f.name });
    }
    pageToken = resp.data.nextPageToken || undefined;
  } while (pageToken);
  return folders;
}

export async function syncDriveLibrary(): Promise<{
  synced: number;
  updated: number;
  removed: number;
  categories: number;
  errors: string[];
}> {
  const errors: string[] = [];
  let synced = 0;
  let updated = 0;

  const drive = await getUncachableGoogleDriveClient();

  const topFolders = await listSubfolders(drive, LIBRARY_FOLDER_ID);
  console.log(`[DriveLibSync] Found ${topFolders.length} category folders (recursive walk, max depth ${MAX_DEPTH})`);

  // Recursively collect every file under each top-level category folder.
  const allFiles: WalkedFile[] = [];
  for (const folder of topFolders) {
    const before = allFiles.length;
    await walkFolder(drive, folder.id, folder.name, 1, allFiles, errors);
    console.log(`[DriveLibSync]   ${folder.name}: ${allFiles.length - before} files`);
  }
  console.log(`[DriveLibSync] Total files discovered: ${allFiles.length}`);

  const existingDriveItems = await db
    .select()
    .from(libraryItems)
    .where(isNotNull(libraryItems.driveFileId));

  const existingByDriveId = new Map(
    existingDriveItems.map((item) => [item.driveFileId, item]),
  );

  const seenDriveIds = new Set<string>();

  for (const file of allFiles) {
    seenDriveIds.add(file.id);

    const title = cleanTitle(file.name);
    const baseSlug = `drive-${slugify(title)}`;
    let slug = baseSlug;
    if (slug.length < 3) slug = `drive-${file.id.substring(0, 8)}`;

    const categorySlug = slugify(file.topCategoryName);
    const existing = existingByDriveId.get(file.id);

    try {
      if (existing) {
        await db
          .update(libraryItems)
          .set({
            title,
            categorySlug,
            contentType: contentTypeFromMime(file.mimeType) as any,
            driveWebViewLink: file.webViewLink || null,
            driveFolderId: file.parentId,
            fileMimeType: file.mimeType,
            fileSize: formatFileSize(file.size),
            // Only overwrite imageUrl if Drive gave us a thumbnail and we don't already have one set manually
            ...(file.thumbnailLink && !existing.imageUrl ? { imageUrl: file.thumbnailLink } : {}),
            updatedAt: new Date(),
          })
          .where(eq(libraryItems.id, existing.id));
        triggerAsyncIngest("library_items", existing.id);
        updated++;
      } else {
        let uniqueSlug = slug;
        let counter = 1;
        while (true) {
          const [conflict] = await db
            .select({ id: libraryItems.id })
            .from(libraryItems)
            .where(eq(libraryItems.slug, uniqueSlug));
          if (!conflict) break;
          uniqueSlug = `${slug}-${counter++}`;
        }

        await db.insert(libraryItems).values({
          title,
          slug: uniqueSlug,
          contentType: contentTypeFromMime(file.mimeType) as any,
          excerpt: `From: ${file.topCategoryName}`,
          categorySlug,
          authorName: "FF PMA Library",
          driveFileId: file.id,
          driveWebViewLink: file.webViewLink || null,
          driveFolderId: file.parentId,
          fileMimeType: file.mimeType,
          fileSize: formatFileSize(file.size),
          imageUrl: file.thumbnailLink || null,
          isActive: true,
          requiresMembership: true,
        });
        synced++;
      }
    } catch (err: any) {
      errors.push(`Upsert "${title}": ${err.message}`);
    }
  }

  let removed = 0;
  for (const [driveId, item] of existingByDriveId) {
    if (!seenDriveIds.has(driveId!) && item.isActive) {
      await db
        .update(libraryItems)
        .set({ isActive: false, updatedAt: new Date() })
        .where(eq(libraryItems.id, item.id));
      removed++;
    }
  }

  console.log(
    `[DriveLibSync] Complete: ${synced} new, ${updated} updated, ${removed} deactivated, ${errors.length} errors`,
  );

  return { synced, updated, removed, categories: topFolders.length, errors };
}

export async function getDriveLibraryCategories(): Promise<
  { slug: string; name: string; count: number }[]
> {
  const items = await db
    .select({
      categorySlug: libraryItems.categorySlug,
    })
    .from(libraryItems)
    .where(
      and(
        isNotNull(libraryItems.driveFileId),
        eq(libraryItems.isActive, true),
      ),
    );

  const counts = new Map<string, number>();
  for (const item of items) {
    const cat = item.categorySlug || "uncategorized";
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([slug, count]) => ({
      slug,
      name: slug
        .replace(/-/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase()),
      count,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
