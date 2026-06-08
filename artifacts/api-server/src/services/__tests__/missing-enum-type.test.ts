import { describe, it, expect } from 'vitest';
import { detectMissingEnumTypes, isAdditiveCreateTypeSql } from '../../ensure-enums';

describe('detectMissingEnumTypes', () => {
  it('returns no missing enum types against a healthy live DB', async () => {
    const missing = await detectMissingEnumTypes();

    expect(
      missing,
      `Live DB is missing enum type(s) declared in @shared/schema:\n` +
        missing.map((m) => `- ${m.createTypeSql}`).join('\n'),
    ).toEqual([]);
  });

  it('renders a runnable CREATE TYPE statement for each missing type', async () => {
    const missing = await detectMissingEnumTypes();

    for (const t of missing) {
      expect(t.createTypeSql).toMatch(
        new RegExp(`^CREATE TYPE "${t.name}" AS ENUM \\(.*\\);$`),
      );
      for (const value of t.values) {
        expect(t.createTypeSql).toContain(`'${value.replace(/'/g, "''")}'`);
      }
    }
  });
});

// The on-demand heal route (/api/sentinel/data-categories/heal) reuses this
// additive-only guard so an operator-triggered self-heal can never run anything
// destructive. Lock down what it accepts/rejects.
describe('isAdditiveCreateTypeSql', () => {
  it('accepts a purely-additive CREATE TYPE ... AS ENUM statement', () => {
    expect(isAdditiveCreateTypeSql(`CREATE TYPE "my_enum" AS ENUM ('a', 'b');`)).toBe(true);
    expect(isAdditiveCreateTypeSql(`CREATE TYPE "my_enum" AS ENUM ('a')`)).toBe(true);
  });

  it('rejects destructive or multi-statement SQL', () => {
    expect(isAdditiveCreateTypeSql(`DROP TYPE "my_enum";`)).toBe(false);
    expect(isAdditiveCreateTypeSql(`ALTER TYPE "my_enum" ADD VALUE 'c';`)).toBe(false);
    expect(
      isAdditiveCreateTypeSql(`CREATE TYPE "my_enum" AS ENUM ('a'); DROP TABLE users;`),
    ).toBe(false);
    expect(isAdditiveCreateTypeSql(`CREATE TABLE foo (id int);`)).toBe(false);
  });
});
