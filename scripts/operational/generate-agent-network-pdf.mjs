// Regenerates ALLIO_Agent_Network_Guide.pdf from the canonical roster.
// Single source of truth: docs/operational/agent-roster.json
// (divisions/agents + the agent->model lineup, operations, and saved-chat copy).
// Counts, totals, and footer page numbers are all derived from that data, so the
// guide can never silently drift out of sync with the roster.
// This script also regenerates docs/operational/agent_guide.txt from the same
// source as a human-readable mirror.
// Run: node scripts/operational/generate-agent-network-pdf.mjs
//
// The PDF/text builders are exported so a guard test can regenerate into memory
// and assert the committed artifact has not drifted from the roster.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/runner/workspace/artifacts/api-server/');
const PDFDocument = require('pdfkit');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ROSTER_PATH = path.join(ROOT, 'docs/operational/agent-roster.json');
export const GUIDE_TXT_PATH = path.join(ROOT, 'docs/operational/agent_guide.txt');
export const PDF_PATH = path.join(ROOT, 'artifacts/ffpma/public/ALLIO_Agent_Network_Guide.pdf');

const OUT = [
  'artifacts/ffpma/public/ALLIO_Agent_Network_Guide.pdf',
  'artifacts/ffpma/dist/public/ALLIO_Agent_Network_Guide.pdf',
].map((p) => path.join(ROOT, p));

export function loadRoster(rosterPath = ROSTER_PATH) {
  return JSON.parse(fs.readFileSync(rosterPath, 'utf8'));
}

// Derive every count/total from the roster so nothing can drift.
export function deriveRoster(roster) {
  const divisions = roster.divisions.map((d) => ({ ...d, count: d.agents.length }));
  const totalAgents = divisions.reduce((n, d) => n + d.count, 0);
  const totalDivisions = divisions.length;
  return {
    meta: roster.meta,
    divisions,
    totalAgents,
    totalDivisions,
    providerRows: roster.providers,
    operates: roster.operations,
  };
}

const C = {
  navy: '#0F1D30',
  blue: '#2A4F7A',
  accent: '#1B6FA0',
  gold: '#B8860B',
  text: '#1A2433',
  muted: '#55657A',
  line: '#D4DEEA',
  band: '#EEF3F9',
};

const PAGE_W = 612, PAGE_H = 792, M = 54;
const CW = PAGE_W - M * 2;
const BOTTOM = PAGE_H - 56; // content must stay above the footer band

// Builds the guide PDF in memory and returns the buffer plus derived totals and
// the final page count. No files are written — callers decide what to do.
export async function buildAgentNetworkPdf(roster) {
  const { meta, divisions, totalAgents, totalDivisions, providerRows, operates } = deriveRoster(roster);

  const doc = new PDFDocument({ size: 'letter', margins: { top: M, bottom: M, left: M, right: M }, autoFirstPage: false, bufferPages: true });
  const chunks = [];
  doc.on('data', (d) => chunks.push(d));

  // Manual page control only — no auto-pagination. Track whether the current
  // page has had real content drawn so we never emit a stray blank page.
  function startPage() {
    doc.addPage();
    doc.x = M;
    doc.y = M;
  }
  function room(h) {
    if (doc.y + h > BOTTOM) startPage();
  }

  function sectionTitle(t, sub) {
    room(48);
    doc.font('Helvetica-Bold').fontSize(13).fillColor(C.blue).text(t, M, doc.y, { width: CW });
    if (sub) doc.font('Helvetica').fontSize(9).fillColor(C.muted).text(sub, M, doc.y + 1, { width: CW });
    doc.moveDown(0.4);
    const y = doc.y;
    doc.moveTo(M, y).lineTo(M + CW, y).lineWidth(0.75).strokeColor(C.line).stroke();
    doc.moveDown(0.45);
  }

  const NUM_W = 24, AGENT_W = 94, TITLE_W = 170;
  const SPEC_W = CW - NUM_W - AGENT_W - TITLE_W;

  function tableHeader() {
    const hy = doc.y;
    doc.font('Helvetica-Bold').fontSize(8).fillColor(C.muted);
    doc.text('#', M, hy, { width: NUM_W });
    doc.text('Agent', M + NUM_W, hy, { width: AGENT_W });
    doc.text('Title', M + NUM_W + AGENT_W, hy, { width: TITLE_W });
    doc.text('Specialty', M + NUM_W + AGENT_W + TITLE_W, hy, { width: SPEC_W });
    doc.y = hy + 13;
  }

  function drawDivision(div, startIndex) {
    sectionTitle(`${div.name}  (${div.count} ${div.count === 1 ? 'Agent' : 'Agents'})`, `${div.blurb}  ·  Lead: ${div.lead}`);
    tableHeader();
    let idx = startIndex;
    for (const [agent, title, spec] of div.agents) {
      const specH = doc.font('Helvetica').fontSize(8).heightOfString(spec, { width: SPEC_W });
      const titleH = doc.font('Helvetica-Bold').fontSize(8).heightOfString(title, { width: TITLE_W });
      const rowH = Math.max(specH, titleH, 11) + 7;
      if (doc.y + rowH > BOTTOM) {
        startPage();
        doc.font('Helvetica-Bold').fontSize(9).fillColor(C.blue).text(`${div.name} (continued)`, M, doc.y, { width: CW });
        doc.y += 15;
        tableHeader();
      }
      const ry = doc.y;
      if ((idx % 2) === 0) {
        doc.rect(M - 4, ry - 2, CW + 8, rowH).fillColor(C.band).fill();
      }
      doc.font('Helvetica').fontSize(8).fillColor(C.muted).text(String(idx), M, ry, { width: NUM_W });
      doc.font('Helvetica-Bold').fontSize(8).fillColor(C.accent).text(agent, M + NUM_W, ry, { width: AGENT_W });
      doc.font('Helvetica-Bold').fontSize(8).fillColor(C.text).text(title, M + NUM_W + AGENT_W, ry, { width: TITLE_W });
      doc.font('Helvetica').fontSize(8).fillColor(C.text).text(spec, M + NUM_W + AGENT_W + TITLE_W, ry, { width: SPEC_W });
      doc.y = ry + rowH;
      idx += 1;
    }
    doc.moveDown(0.5);
    return idx;
  }

  // ---------- Cover ----------
  startPage();
  doc.rect(0, 0, PAGE_W, PAGE_H).fillColor(C.navy).fill();
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13)
    .text(meta.product, 0, 150, { width: PAGE_W, align: 'center' });
  doc.fillColor('#D4A843').font('Helvetica-Bold').fontSize(28)
    .text(meta.title, M, 178, { width: CW, align: 'center' });
  doc.fillColor('#C8D6E5').font('Helvetica').fontSize(11)
    .text(`${meta.organization}  (EIN: ${meta.ein})`, 0, 232, { width: PAGE_W, align: 'center' });
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14)
    .text(`${totalAgents} Agents  |  ${totalDivisions} Divisions  |  1 Mission`, 0, 258, { width: PAGE_W, align: 'center' });
  doc.fillColor('#8FA6BE').font('Helvetica').fontSize(10)
    .text(meta.edition, 0, 284, { width: PAGE_W, align: 'center' });
  doc.fillColor('#C8D6E5').font('Helvetica-Oblique').fontSize(11)
    .text(`"${meta.motto}"`, 0, 332, { width: PAGE_W, align: 'center' });

  let cy = 396;
  const tx = M + 96;
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#8FA6BE');
  doc.text('Division', tx, cy, { width: 200 });
  doc.text('Agents', tx + 200, cy, { width: 60, align: 'center' });
  doc.text('Lead', tx + 262, cy, { width: 140 });
  cy += 16;
  for (const d of divisions) {
    doc.font('Helvetica').fontSize(9).fillColor('#E6EEF6');
    doc.text(d.name.replace(' Division', ''), tx, cy, { width: 200 });
    doc.text(String(d.count), tx + 200, cy, { width: 60, align: 'center' });
    doc.text(d.lead, tx + 262, cy, { width: 140 });
    cy += 15;
  }
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#D4A843');
  doc.text('TOTAL', tx, cy + 4, { width: 200 });
  doc.text(String(totalAgents), tx + 200, cy + 4, { width: 60, align: 'center' });

  // ---------- Roster ----------
  startPage();
  let runningIndex = 1;
  for (const div of divisions) {
    if (doc.y + 70 > BOTTOM) startPage();
    runningIndex = drawDivision(div, runningIndex);
  }

  // ---------- Operations / Providers / Saved chats / Management ----------
  startPage();
  sectionTitle('How the Network Operates');
  for (const [k, v] of operates) {
    const h = Math.max(doc.font('Helvetica').fontSize(9).heightOfString(v, { width: CW - 140 }), 11) + 5;
    room(h);
    const ry = doc.y;
    doc.font('Helvetica-Bold').fontSize(9).fillColor(C.accent).text(k, M, ry, { width: 130 });
    doc.font('Helvetica').fontSize(9).fillColor(C.text).text(v, M + 140, ry, { width: CW - 140 });
    doc.y = ry + h;
  }
  doc.moveDown(0.6);

  sectionTitle('AI Provider Architecture', 'Each agent runs on the model best suited to its job. The live agent registry is authoritative; the lineup below is current.');
  for (const [k, v] of providerRows) {
    const h = Math.max(doc.font('Helvetica').fontSize(8.5).heightOfString(v, { width: CW - 172 }), 11) + 7;
    room(h);
    const ry = doc.y;
    doc.font('Helvetica-Bold').fontSize(9).fillColor(C.gold).text(k, M, ry, { width: 165 });
    doc.font('Helvetica').fontSize(8.5).fillColor(C.text).text(v, M + 172, ry, { width: CW - 172 });
    doc.y = ry + h;
  }
  doc.moveDown(0.6);

  sectionTitle('Conversation History & Saved Chats');
  room(60);
  doc.font('Helvetica').fontSize(9.5).fillColor(C.text).text(
    roster.savedChats,
    M, doc.y, { width: CW });
  doc.moveDown(0.8);

  sectionTitle('Management Access');
  const mgmt = roster.management;
  for (const m of mgmt) {
    const h = doc.font('Helvetica').fontSize(9).heightOfString('\u2022  ' + m, { width: CW }) + 3;
    room(h);
    doc.font('Helvetica').fontSize(9).fillColor(C.text).text('\u2022  ' + m, M, doc.y, { width: CW });
    doc.y += 2;
  }
  doc.moveDown(1);
  room(24);
  doc.font('Helvetica-Oblique').fontSize(9).fillColor(C.muted)
    .text(`"${meta.motto}"  ·  ${meta.organization}  |  Private Member Association  ·  Constitutional Authority: First & Fourteenth Amendments`, M, doc.y, { width: CW, align: 'center' });

  // ---------- Footers (stamped after all content; correct page numbers) ----------
  const range = doc.bufferedPageRange();
  const total = range.count;
  for (let i = 0; i < total; i++) {
    doc.switchToPage(range.start + i);
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // allow writing in the footer band
    doc.font('Helvetica').fontSize(7.5).fillColor(i === 0 ? '#8FA6BE' : C.muted)
      .text(`${meta.product} ${meta.title}  |  ${meta.organization}  |  Page ${i + 1} of ${total}`,
        M, PAGE_H - 34, { width: CW, align: 'center', lineBreak: false });
    doc.page.margins.bottom = oldBottom;
  }

  doc.flushPages();
  doc.end();

  await new Promise((res) => doc.on('end', res));
  const buffer = Buffer.concat(chunks);
  return { buffer, totalPages: total, totalAgents, totalDivisions };
}

// ---------- Human-readable mirror (regenerated from the same source) ----------
export function buildGuideText(roster) {
  const { meta, divisions, totalAgents, totalDivisions, providerRows, operates } = deriveRoster(roster);
  const L = [];
  L.push(`${meta.product} ${meta.title}`);
  L.push(`${meta.organization} (EIN: ${meta.ein})`);
  L.push(`${totalAgents} Agents | ${totalDivisions} Divisions | 1 Mission`);
  L.push(meta.edition);
  L.push('');
  L.push('MISSION');
  L.push(meta.mission);
  L.push(`"${meta.motto}"`);
  L.push('');
  L.push('PHILOSOPHY');
  L.push(meta.philosophy);
  L.push('');
  L.push('DIVISION OVERVIEW');
  for (const d of divisions) {
    L.push(`  ${d.name.replace(' Division', '').padEnd(14)} ${String(d.count).padStart(2)}  Lead: ${d.lead}`);
  }
  L.push(`  ${'TOTAL'.padEnd(14)} ${String(totalAgents).padStart(2)}`);
  L.push('');
  let idx = 1;
  for (const d of divisions) {
    L.push(`${d.name.toUpperCase()} (${d.count} ${d.count === 1 ? 'Agent' : 'Agents'})`);
    L.push(d.blurb);
    for (const [agent, title, spec] of d.agents) {
      L.push(`  ${String(idx).padStart(2)}. ${agent} — ${title}`);
      L.push(`      ${spec}`);
      idx += 1;
    }
    L.push('');
  }
  L.push('HOW THE NETWORK OPERATES');
  for (const [k, v] of operates) L.push(`  ${k}: ${v}`);
  L.push('');
  L.push('AI PROVIDER ARCHITECTURE');
  L.push('Each agent runs on the model best suited to its job. The live agent registry is authoritative; the lineup below is current.');
  for (const [k, v] of providerRows) L.push(`  ${k}: ${v}`);
  L.push('');
  L.push('CONVERSATION HISTORY & SAVED CHATS');
  L.push(roster.savedChats);
  L.push('');
  L.push('MANAGEMENT ACCESS');
  for (const m of roster.management) L.push(`  - ${m}`);
  L.push('');
  L.push(`"${meta.motto}"`);
  L.push(`${meta.organization} | Private Member Association`);
  L.push('Constitutional Authority: First & Fourteenth Amendments');
  return L.join('\n') + '\n';
}

// ---------- CLI entry point ----------
async function main() {
  const roster = loadRoster();
  const { buffer, totalPages } = await buildAgentNetworkPdf(roster);
  for (const out of OUT) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buffer);
    console.log(`wrote ${out} (${buffer.length} bytes, ${totalPages} pages)`);
  }
  fs.writeFileSync(GUIDE_TXT_PATH, buildGuideText(roster));
  console.log(`wrote ${GUIDE_TXT_PATH} (mirror of agent-roster.json)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await main();
}
