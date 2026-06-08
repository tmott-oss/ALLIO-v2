#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';

const SRC_DIR = 'data/frequency-library/pt-master-2025';
const OUT_JSON = 'data/frequency-library/parsed/pt-master-2025.json';

const CATEGORY_RULES = [
  { rx: /cancer|carcinoma|adenocarc|melanoma|lymphoma|leukemia|tumou?r/i, category: 'oncology' },
  { rx: /virus|viral|covid|herpes|hpv|polyoma|chikungunya|distemper|flu/i, category: 'antiviral' },
  { rx: /bacter|borrelia|brucella|c-diff|clostridium|chlamydia|aeromonas|bacillus|abscess|streptococ|staph/i, category: 'antibacterial' },
  { rx: /candida|fungus|mold|aspergillus|mycot/i, category: 'antifungal' },
  { rx: /parasit|worm|protozoa|giardia|amoeb/i, category: 'antiparasitic' },
  { rx: /detox|cleanse|lymph/i, category: 'detox' },
  { rx: /brain|cognitive|memory|focus/i, category: 'neuro' },
  { rx: /sleep|relax|recuperat|insomnia/i, category: 'sleep_relaxation' },
  { rx: /pain|inflamm/i, category: 'pain' },
  { rx: /allerg|sensitiv/i, category: 'allergy' },
  { rx: /diabet|metabolic|thyroid/i, category: 'endocrine' },
  { rx: /arthrit|joint|fibro|behcet/i, category: 'autoimmune_msk' },
  { rx: /copd|asthma|respirator|lung/i, category: 'respiratory' },
  { rx: /eye|cataract|conjunctiv|vision/i, category: 'ophthalmic' },
  { rx: /skin|acne|psoriasis|eczema/i, category: 'dermatology' },
  { rx: /heart|cardio|circulat/i, category: 'cardiovascular' },
  { rx: /colloidal silver|cs generation|startup/i, category: 'utility' },
  { rx: /clairvoy|chakra|meditat|spiritual/i, category: 'consciousness' },
];

function categorize(name) {
  const n = name || '';
  for (const r of CATEGORY_RULES) if (r.rx.test(n)) return r.category;
  return 'general';
}

function modalityFromWaveform(waveform) {
  const w = (waveform || '').toLowerCase();
  if (w.includes('square')) return 'rife_legacy';
  if (w.includes('sine')) return 'modern_plasma';
  if (w.includes('triangle') || w.includes('saw')) return 'modern_plasma';
  return 'rife_legacy';
}

const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: true });

function parseFile(filename) {
  const raw = fs.readFileSync(path.join(SRC_DIR, filename), 'utf8');
  let xml;
  try {
    xml = parser.parse(raw);
  } catch (e) {
    return { error: `parse-error: ${e.message}`, filename };
  }
  const session = xml.SESSION || xml.session;
  if (!session) return { error: 'no-session-tag', filename };

  const name = (session.NAME ?? '').toString().trim() || filename.replace(/\.xml$/i, '');
  const description = (session.DESCRIPTION ?? '').toString().trim();
  const created = (session.CREATION_DATE ?? '').toString().trim() || null;
  const modified = (session.MODIFY_DATE ?? '').toString().trim() || null;

  const itemsRaw = session.ITEM ?? [];
  const items = (Array.isArray(itemsRaw) ? itemsRaw : [itemsRaw]).map((it) => ({
    playIndex: Number(it.PLAY_INDEX ?? 0),
    waveform: (it.FUNCTION ?? 'Square').toString(),
    frequencyMilliHz: Number(it.FREQUENCY ?? 0),
    offset: Number(it.OFFSET ?? 0),
    amplitude: Number(it.AMPLITUDE ?? 0),
    durationSec: Number(it.PLAY_DURATION ?? 0),
  })).filter(i => i.frequencyMilliHz > 0);

  const totalDuration = items.reduce((a, i) => a + i.durationSec, 0);
  const freqsHz = items.map(i => +(i.frequencyMilliHz / 1000).toFixed(3));
  const minHz = freqsHz.length ? Math.min(...freqsHz) : 0;
  const maxHz = freqsHz.length ? Math.max(...freqsHz) : 0;
  const waveforms = Array.from(new Set(items.map(i => i.waveform)));
  const modality = waveforms.length ? modalityFromWaveform(waveforms[0]) : 'rife_legacy';

  return {
    sourceFile: filename,
    title: name,
    // Slug is derived from the source filename (stripped of .xml) so each of
    // the 224 XML files lands as its own row even when the SESSION/NAME is
    // duplicated across files. The title remains the human-readable NAME.
    slug: filename.replace(/\.xml$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 140),
    category: categorize(name),
    modality,
    waveforms,
    frequencyCount: items.length,
    primaryFrequenciesHz: freqsHz.slice(0, 24),
    allFrequenciesHz: freqsHz,
    minHz,
    maxHz,
    totalDurationSec: totalDuration,
    description,
    createdDate: created,
    modifiedDate: modified,
    items,
  };
}

function main() {
  if (!fs.existsSync(SRC_DIR)) {
    console.error('Source dir missing:', SRC_DIR);
    process.exit(1);
  }
  const files = fs.readdirSync(SRC_DIR).filter(f => f.toLowerCase().endsWith('.xml')).sort();
  const parsed = [];
  const errors = [];
  for (const f of files) {
    const r = parseFile(f);
    if (r.error) errors.push(r);
    else parsed.push(r);
  }
  fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
  fs.writeFileSync(OUT_JSON, JSON.stringify(parsed, null, 2));

  const byCategory = parsed.reduce((m, p) => { m[p.category] = (m[p.category] || 0) + 1; return m; }, {});
  const byModality = parsed.reduce((m, p) => { m[p.modality] = (m[p.modality] || 0) + 1; return m; }, {});
  const totalItems = parsed.reduce((a, p) => a + p.frequencyCount, 0);

  console.log(`Parsed ${parsed.length}/${files.length} sessions, ${totalItems} frequency items`);
  console.log('By category:', byCategory);
  console.log('By modality:', byModality);
  if (errors.length) console.log('Errors:', errors.length, errors.slice(0, 5));
  console.log('Wrote:', OUT_JSON);
}

main();
