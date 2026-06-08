import { describe, it, expect } from 'vitest';
import { db } from '../../db';
import * as schema from '@shared/schema';
import { sql } from 'drizzle-orm';
import { isPgEnum } from '../../ensure-enums';

describe('pgEnum drift guard', () => {
  it('every value declared in each schema pgEnum also exists in the live DB enum', async () => {
    const declaredEnums = (Object.values(schema) as unknown[])
      .filter(isPgEnum)
      .map((e) => ({ name: e.enumName, values: e.enumValues }));

    expect(
      declaredEnums.length,
      'No pgEnum declarations found in @shared/schema',
    ).toBeGreaterThan(0);

    const result = await db.execute(
      sql`SELECT t.typname AS enum_name, e.enumlabel AS value
          FROM pg_enum e
          JOIN pg_type t ON t.oid = e.enumtypid`,
    );

    const liveByEnum = new Map<string, Set<string>>();
    for (const row of result.rows as { enum_name: string; value: string }[]) {
      let set = liveByEnum.get(row.enum_name);
      if (!set) {
        set = new Set<string>();
        liveByEnum.set(row.enum_name, set);
      }
      set.add(row.value);
    }

    const problems: string[] = [];

    for (const { name, values } of declaredEnums) {
      const live = liveByEnum.get(name);

      if (!live || live.size === 0) {
        problems.push(
          `Enum "${name}" is declared in the schema but does not exist in the live DB. ` +
            `Create it with: CREATE TYPE ${name} AS ENUM (${values
              .map((v) => `'${v}'`)
              .join(', ')}); (and add it to the boot/test-setup ensure list).`,
        );
        continue;
      }

      const missing = values.filter((value) => !live.has(value));

      if (missing.length > 0) {
        problems.push(
          `Enum "${name}" declares value(s) missing from the live DB: ${missing.join(', ')}. ` +
            `Add each with: ${missing
              .map(
                (v) => `ALTER TYPE ${name} ADD VALUE IF NOT EXISTS '${v}'`,
              )
              .join('; ')} (and to the boot/test-setup ensure list).`,
        );
      }
    }

    expect(problems, `Schema/DB enum drift detected:\n${problems.join('\n')}`).toEqual([]);
  });
});
