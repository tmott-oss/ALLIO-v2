/**
 * One-shot provisioner — creates the agent folders + their `output/`
 * subfolder for every registered agent that AUTO-IMPLEMENTER's Drive
 * health check is currently flagging as missing.
 *
 * Run: pnpm --filter @workspace/api-server exec tsx scripts/provision-missing-agent-folders.ts
 *
 * Idempotent — re-running is safe (existing folders are reused, not
 * duplicated).
 */
import 'dotenv/config';
import { getUncachableGoogleDriveClient, listFolderContents } from '../src/services/drive';

const OFFICIAL_ALLIO_FOLDER_ID = '1ui5cbRdyVhIojeG44EYg17puOdt4bStH';

const AGENT_DIVISION_MAP: Record<string, string> = {
  ATHENA: 'Executive',
  OPENCLAW: 'Executive',
  AURORA: 'Marketing',
  PEXEL: 'Marketing',
  AEGIS: 'Legal',
  GAVEL: 'Legal',
  SCRIBE: 'Legal',
  ARACHNE: 'Engineering',
  BLOCKFORGE: 'Engineering',
  CYPHER: 'Engineering',
  DAEDALUS: 'Engineering',
  MERCURY: 'Engineering',
  NEXUS: 'Engineering',
  SERPENS: 'Engineering',
  ENTHEOS: 'Science',
  HIPPOCRATES: 'Science',
  MICROBIA: 'Science',
  ORACLE: 'Science',
  PARACELSUS: 'Science',
  QUANTUM: 'Science',
  SYNTHESIS: 'Science',
  TERRA: 'Science',
  VITALIS: 'Science',
  'ALLIO-SUPPORT': 'Support',
  DIANE: 'Support',
  'MAX-MINERAL': 'Support',
  PAT: 'Support',
  PETE: 'Support',
  SAM: 'Support',
};

async function ensureFolder(
  drive: any,
  name: string,
  parentId: string,
): Promise<{ id: string; created: boolean }> {
  const contents = await listFolderContents(parentId);
  const existing = contents.find(
    (f) =>
      f.mimeType === 'application/vnd.google-apps.folder' &&
      f.name.toLowerCase() === name.toLowerCase(),
  );
  if (existing) return { id: existing.id, created: false };

  const created = await drive.files.create({
    requestBody: {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    },
    fields: 'id, name',
    supportsAllDrives: true,
  });
  return { id: created.data.id!, created: true };
}

async function main() {
  const drive = await getUncachableGoogleDriveClient();
  console.log('[PROVISIONER] Drive client OK');

  const allioContents = await listFolderContents(OFFICIAL_ALLIO_FOLDER_ID);
  const divisionsFolder = allioContents.find(
    (f) => f.name === '02_DIVISIONS' && f.mimeType === 'application/vnd.google-apps.folder',
  );
  if (!divisionsFolder) {
    console.error('[PROVISIONER] 02_DIVISIONS not found inside ALLIO root — aborting');
    process.exit(1);
  }
  console.log(`[PROVISIONER] 02_DIVISIONS folder id=${divisionsFolder.id}`);

  const divisions = await listFolderContents(divisionsFolder.id);
  const divisionFolderByName = new Map<string, string>();
  for (const d of divisions) {
    if (d.mimeType === 'application/vnd.google-apps.folder') {
      divisionFolderByName.set(d.name.toLowerCase(), d.id);
    }
  }
  console.log(`[PROVISIONER] Found ${divisionFolderByName.size} division folders: ${Array.from(divisionFolderByName.keys()).join(', ')}`);

  const report: Array<{ agent: string; division: string; agentFolder: string; outputFolder: string; agentCreated: boolean; outputCreated: boolean }> = [];

  for (const [agentId, divisionName] of Object.entries(AGENT_DIVISION_MAP)) {
    const divisionFolderId = divisionFolderByName.get(divisionName.toLowerCase());
    if (!divisionFolderId) {
      console.error(`[PROVISIONER] SKIP ${agentId} — division folder "${divisionName}" not found`);
      continue;
    }

    const agentFolder = await ensureFolder(drive, agentId, divisionFolderId);
    const outputFolder = await ensureFolder(drive, 'output', agentFolder.id);

    report.push({
      agent: agentId,
      division: divisionName,
      agentFolder: agentFolder.id,
      outputFolder: outputFolder.id,
      agentCreated: agentFolder.created,
      outputCreated: outputFolder.created,
    });

    const tag = agentFolder.created ? 'CREATED' : 'exists';
    const outTag = outputFolder.created ? 'CREATED' : 'exists';
    console.log(`  [${tag.padEnd(7)}] ${divisionName}/${agentId}/  output:[${outTag}]`);
  }

  const created = report.filter((r) => r.agentCreated).length;
  const outputCreated = report.filter((r) => r.outputCreated).length;
  console.log(`\n[PROVISIONER] DONE. Agent folders created: ${created}, output folders created: ${outputCreated}, total agents processed: ${report.length}`);
}

main().catch((err) => {
  console.error('[PROVISIONER] FAILED:', err?.message ?? err);
  console.error(err?.stack);
  process.exit(1);
});
