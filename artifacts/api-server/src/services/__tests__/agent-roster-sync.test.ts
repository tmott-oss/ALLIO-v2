import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { agents } from '@shared/agents';

// Guards against silent drift between the two agent rosters:
//   - lib/shared/src/agents.ts            (runtime registry: DB seed, chat, divisions)
//   - docs/operational/agent-roster.json  (customer-facing guide / PDF source)
// If you add, remove, or move an agent in one, update the other or this test fails.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const ROSTER_PATH = path.join(ROOT, 'docs/operational/agent-roster.json');

interface RosterDivision {
  name: string;
  lead: string;
  agents: [string, string, string][];
}
interface Roster {
  divisions: RosterDivision[];
}

const roster: Roster = JSON.parse(readFileSync(ROSTER_PATH, 'utf8'));

// Roster division name (e.g. "Executive Division") -> registry division key.
const divisionKey = (name: string): string => name.split(' ')[0].toLowerCase();

// Registry agent id ("dr-formula") normalises to the roster's display id ("DR-FORMULA").
const registryByDivision = (): Record<string, Set<string>> => {
  const map: Record<string, Set<string>> = {};
  for (const a of agents) {
    (map[a.division] ??= new Set()).add(a.id.toUpperCase());
  }
  return map;
};

const rosterByDivision = (): Record<string, Set<string>> => {
  const map: Record<string, Set<string>> = {};
  for (const d of roster.divisions) {
    map[divisionKey(d.name)] = new Set(d.agents.map((row) => row[0].toUpperCase()));
  }
  return map;
};

describe('agent roster sync (registry <-> guide)', () => {
  const registry = registryByDivision();
  const guide = rosterByDivision();

  it('covers the same set of divisions', () => {
    expect(Object.keys(guide).sort()).toEqual(Object.keys(registry).sort());
  });

  for (const division of Object.keys(registryByDivision())) {
    it(`division "${division}" lists identical agents in both sources`, () => {
      const reg = [...(registry[division] ?? [])].sort();
      const gde = [...(guide[division] ?? [])].sort();

      const missingFromGuide = reg.filter((id) => !guide[division]?.has(id));
      const missingFromRegistry = gde.filter((id) => !registry[division]?.has(id));

      expect(
        missingFromGuide,
        `Agents in registry but missing from guide (${division}): ${missingFromGuide.join(', ')}`,
      ).toEqual([]);
      expect(
        missingFromRegistry,
        `Agents in guide but missing from registry (${division}): ${missingFromRegistry.join(', ')}`,
      ).toEqual([]);
    });
  }

  it('matches the agreed per-division counts', () => {
    const counts = Object.fromEntries(
      Object.entries(registry).map(([k, v]) => [k, v.size]),
    );
    expect(counts).toEqual({
      executive: 5,
      marketing: 5,
      financial: 1,
      legal: 5,
      engineering: 10,
      science: 13,
      support: 8,
    });
  });
});
