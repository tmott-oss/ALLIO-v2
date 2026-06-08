import * as fs from "fs";
import * as path from "path";
import { getUncachableGoogleDriveClient } from "../services/drive";

// Legacy folder ID is never hardcoded in src/** (task #429 acceptance check).
// Pass via env so this script stays a one-off audit tool, not a second source
// of truth. Default falls back to the env var only.
const LEGACY_FOLDER_ID: string = (() => {
  const id = process.env.LEGACY_ALLIO_FOLDER_ID;
  if (!id) {
    console.error("[audit] LEGACY_ALLIO_FOLDER_ID env var is required");
    process.exit(2);
  }
  return id;
})();

interface InventoryEntry {
  id: string;
  name: string;
  mimeType: string;
  size: string | null;
  modifiedTime: string | null;
  webViewLink: string | null;
  folderPath: string;
}

async function walk(drive: any, folderId: string, folderPath: string, out: InventoryEntry[]): Promise<void> {
  let pageToken: string | undefined;
  do {
    const resp: any = await drive.files.list({
      q: `'${folderId}' in parents and trashed=false`,
      fields: "nextPageToken, files(id, name, mimeType, size, modifiedTime, webViewLink)",
      pageSize: 1000,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      pageToken,
    });
    for (const f of resp.data.files ?? []) {
      const entry: InventoryEntry = {
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        size: f.size ?? null,
        modifiedTime: f.modifiedTime ?? null,
        webViewLink: f.webViewLink ?? null,
        folderPath,
      };
      out.push(entry);
      if (f.mimeType === "application/vnd.google-apps.folder") {
        await walk(drive, f.id, `${folderPath}/${f.name}`, out);
      }
    }
    pageToken = resp.data.nextPageToken ?? undefined;
  } while (pageToken);
}

async function main() {
  const drive = await getUncachableGoogleDriveClient();
  const root = await drive.files.get({
    fileId: LEGACY_FOLDER_ID,
    fields: "id, name, mimeType, parents, trashed",
    supportsAllDrives: true,
  });
  console.log(`[audit] legacy root: ${root.data.name} (${root.data.id}) trashed=${root.data.trashed}`);
  const inventory: InventoryEntry[] = [];
  await walk(drive, LEGACY_FOLDER_ID, `/${root.data.name}`, inventory);
  const report = {
    generatedAt: new Date().toISOString(),
    legacyFolderId: LEGACY_FOLDER_ID,
    legacyFolderName: root.data.name,
    fileCount: inventory.length,
    inventory,
  };
  const outPath = path.join(process.cwd(), "legacy-allio-folder-audit.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(`[audit] wrote ${inventory.length} entries to ${outPath}`);
}

main().catch((err) => {
  console.error("[audit] failed:", err);
  process.exit(1);
});
