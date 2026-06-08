import { describe, it, expect, vi, beforeEach } from 'vitest';

// Capture every statement the routine issues so we can assert on what ran.
const executed: string[] = [];
// Names whose CREATE TYPE should be made to fail (simulate a DB-side error).
const failOn = new Set<string>();

vi.mock('../../artifacts/api-server/src/db', () => ({
  db: {
    execute: vi.fn(async (statement: any) => {
      // sql.raw(...) yields an object whose serialized SQL we can recover; the
      // routine builds it from the type name, so a substring match is enough.
      const text: string =
        typeof statement === 'string'
          ? statement
          : statement?.sql ?? statement?.queryChunks?.map((c: any) => c?.value ?? '').join('') ?? JSON.stringify(statement);
      executed.push(text);
      for (const name of failOn) {
        if (text.includes(`"${name}"`)) {
          throw new Error(`boom for ${name}`);
        }
      }
      return { rows: [] };
    }),
  },
}));

vi.mock('@shared/schema', () => ({}));

import {
  isAdditiveCreateTypeSql,
  autoProvisionMissingEnumTypes,
  handleMissingEnumTypes,
  type MissingEnumType,
} from '../../artifacts/api-server/src/ensure-enums';

function missing(name: string): MissingEnumType {
  return {
    name,
    values: ['a', 'b'],
    createTypeSql: `CREATE TYPE "${name}" AS ENUM ('a', 'b');`,
  };
}

beforeEach(() => {
  executed.length = 0;
  failOn.clear();
});

describe('isAdditiveCreateTypeSql', () => {
  it('accepts a single CREATE TYPE ... AS ENUM statement', () => {
    expect(isAdditiveCreateTypeSql(`CREATE TYPE "foo" AS ENUM ('a', 'b');`)).toBe(true);
    expect(isAdditiveCreateTypeSql(`CREATE TYPE "foo" AS ENUM ('a')`)).toBe(true);
  });

  it('rejects non-additive or multi-statement SQL', () => {
    expect(isAdditiveCreateTypeSql(`DROP TYPE "foo";`)).toBe(false);
    expect(isAdditiveCreateTypeSql(`ALTER TYPE "foo" ADD VALUE 'x';`)).toBe(false);
    expect(
      isAdditiveCreateTypeSql(`CREATE TYPE "foo" AS ENUM ('a'); DROP TABLE users;`),
    ).toBe(false);
    expect(isAdditiveCreateTypeSql(``)).toBe(false);
  });
});

describe('autoProvisionMissingEnumTypes', () => {
  it('issues CREATE TYPE for every additive missing type', async () => {
    const result = await autoProvisionMissingEnumTypes([missing('cat_one'), missing('cat_two')]);

    expect(result.provisioned.map((t) => t.name)).toEqual(['cat_one', 'cat_two']);
    expect(result.failed).toEqual([]);
    expect(executed.some((s) => s.includes('"cat_one"'))).toBe(true);
    expect(executed.some((s) => s.includes('"cat_two"'))).toBe(true);
  });

  it('reports a failed CREATE TYPE without throwing', async () => {
    failOn.add('cat_bad');
    const result = await autoProvisionMissingEnumTypes([missing('cat_ok'), missing('cat_bad')]);

    expect(result.provisioned.map((t) => t.name)).toEqual(['cat_ok']);
    expect(result.failed.map((f) => f.type.name)).toEqual(['cat_bad']);
    expect(result.failed[0].error).toContain('boom');
  });

  it('never runs a non-additive statement and reports it as failed', async () => {
    const sneaky: MissingEnumType = {
      name: 'cat_evil',
      values: ['a'],
      createTypeSql: `CREATE TYPE "cat_evil" AS ENUM ('a'); DROP TABLE users;`,
    };
    const result = await autoProvisionMissingEnumTypes([sneaky]);

    expect(result.provisioned).toEqual([]);
    expect(result.failed.map((f) => f.type.name)).toEqual(['cat_evil']);
    expect(executed).toEqual([]);
  });
});

// Locks in the boot-time gate: the data-category self-heal stays OFF unless
// AUTO_PROVISION_MISSING_ENUM_TYPES is explicitly enabled. A regression that
// flips the default on would let a fresh prod DB mutate its own schema.
describe('handleMissingEnumTypes (self-heal gate)', () => {
  function makeSentinel() {
    return {
      notifyMissingDataCategories: vi.fn(async () => {}),
      notifyProvisionedDataCategories: vi.fn(async () => {}),
    };
  }

  it('flag off: warns only and runs NO CREATE TYPE', async () => {
    const sentinel = makeSentinel();
    const types = [missing('cat_one'), missing('cat_two')];

    await handleMissingEnumTypes({
      missing: types,
      autoHealEnabled: false,
      sentinel,
    });

    // Self-heal must not touch the schema when the flag is off.
    expect(executed).toEqual([]);
    expect(sentinel.notifyProvisionedDataCategories).not.toHaveBeenCalled();
    expect(sentinel.notifyMissingDataCategories).toHaveBeenCalledTimes(1);
    expect(sentinel.notifyMissingDataCategories).toHaveBeenCalledWith(types);
  });

  it('flag on: provisions and raises the distinct provisioned alert (not the missing one)', async () => {
    const sentinel = makeSentinel();

    await handleMissingEnumTypes({
      missing: [missing('cat_one'), missing('cat_two')],
      autoHealEnabled: true,
      sentinel,
    });

    // CREATE TYPE ran for every additive missing type.
    expect(executed.some((s) => s.includes('"cat_one"'))).toBe(true);
    expect(executed.some((s) => s.includes('"cat_two"'))).toBe(true);
    expect(sentinel.notifyProvisionedDataCategories).toHaveBeenCalledTimes(1);
    expect(
      sentinel.notifyProvisionedDataCategories.mock.calls[0][0].map((t: any) => t.name),
    ).toEqual(['cat_one', 'cat_two']);
    // Nothing still missing => no warn-only alert.
    expect(sentinel.notifyMissingDataCategories).not.toHaveBeenCalled();
  });

  it('flag on with a partial failure: provisioned alert for what healed, warn for what is still missing', async () => {
    failOn.add('cat_bad');
    const sentinel = makeSentinel();

    await handleMissingEnumTypes({
      missing: [missing('cat_ok'), missing('cat_bad')],
      autoHealEnabled: true,
      sentinel,
    });

    expect(sentinel.notifyProvisionedDataCategories).toHaveBeenCalledTimes(1);
    expect(
      sentinel.notifyProvisionedDataCategories.mock.calls[0][0].map((t: any) => t.name),
    ).toEqual(['cat_ok']);
    expect(sentinel.notifyMissingDataCategories).toHaveBeenCalledTimes(1);
    expect(
      sentinel.notifyMissingDataCategories.mock.calls[0][0].map((t: any) => t.name),
    ).toEqual(['cat_bad']);
  });

  it('no missing types: raises no alert and runs nothing, regardless of flag', async () => {
    const sentinel = makeSentinel();

    await handleMissingEnumTypes({ missing: [], autoHealEnabled: false, sentinel });
    await handleMissingEnumTypes({ missing: [], autoHealEnabled: true, sentinel });

    expect(executed).toEqual([]);
    expect(sentinel.notifyMissingDataCategories).not.toHaveBeenCalled();
    expect(sentinel.notifyProvisionedDataCategories).not.toHaveBeenCalled();
  });
});
