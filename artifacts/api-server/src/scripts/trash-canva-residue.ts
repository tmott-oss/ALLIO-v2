/**
 * One-off: permanently trash retired-Canva-integration residue files from Drive.
 * These match filename patterns like `*_CANVA_Link_*` and `support_for_*_CANVA_*`.
 * Files are moved to Drive trash (recoverable for 30 days), not hard-deleted.
 *
 * Run: pnpm --filter @workspace/api-server exec tsx src/scripts/trash-canva-residue.ts
 */
import { getUncachableGoogleDriveClient } from '../services/drive';

// Drive's `name contains` tokenizes on underscores so 'CANVA_Link' returns 0.
// The spam files are all prefixed `support_for_<AGENT>_CANVA_Link_<ts>`, so
// we widen to `name contains 'support_for'` and filter client-side with regex.
// Also catch the 5 stray "Take a look at my Canva design!" entries.
const QUERIES = [
  "name contains 'support_for' and trashed = false",
  "name contains 'Canva design' and trashed = false",
];
const FILENAME_RE = /(_CANVA_Link_|^support_for_.*_CANVA_|^Take a look at my Canva design)/i;
// Defense-in-depth: only auto-trash Google-native files (Docs/Sheets/shortcuts).
// Real binaries with matching names are listed but not trashed.
const SAFE_MIME_PREFIX = 'application/vnd.google-apps';

async function main() {
  const drive = await getUncachableGoogleDriveClient();
  const seen = new Set<string>();
  const hits: Array<{ id: string; name: string; mimeType?: string }> = [];

  for (const q of QUERIES) {
    let pageToken: string | undefined;
    do {
      const res: any = await drive.files.list({
        q,
        fields: 'nextPageToken, files(id, name, mimeType, parents, trashed)',
        pageSize: 1000,
        pageToken,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: 'allDrives',
      });
      for (const f of (res.data.files || [])) {
        if (f.id && !seen.has(f.id) && FILENAME_RE.test(f.name || '')) {
          seen.add(f.id);
          hits.push({ id: f.id, name: f.name, mimeType: f.mimeType });
        }
      }
      pageToken = res.data.nextPageToken;
    } while (pageToken);
  }

  console.log(`[trash-canva-residue] Found ${hits.length} files to trash:`);
  for (const f of hits) console.log(`  - ${f.name} (${f.id})`);

  let trashed = 0;
  let failed = 0;
  let skippedUnsafe = 0;
  for (const f of hits) {
    if (!(f.mimeType || '').startsWith(SAFE_MIME_PREFIX)) {
      skippedUnsafe++;
      console.log(`  - SKIP (non-google-native mime=${f.mimeType}): ${f.name}`);
      continue;
    }
    try {
      await drive.files.update({
        fileId: f.id,
        requestBody: { trashed: true },
        supportsAllDrives: true,
      });
      trashed++;
    } catch (err: any) {
      failed++;
      console.error(`  ✗ Failed to trash ${f.name}: ${err.message}`);
    }
  }
  console.log(`[trash-canva-residue] Done. Trashed=${trashed} Failed=${failed} SkippedUnsafe=${skippedUnsafe}`);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error('[trash-canva-residue] FATAL:', err);
  process.exit(1);
});
