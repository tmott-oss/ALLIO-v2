import { describe, it, expect } from 'vitest';
import { db } from '../../db';
import { detectSchemaDrift, breakingDrift } from '../schema-audit';

describe('schema-drift missing-table guard', () => {
  it('no pgTable declared in @shared/schema is absent from the live DB', async () => {
    const result = await detectSchemaDrift(db);
    const { missingTables } = breakingDrift(result);

    expect(
      missingTables,
      `Live DB is missing table(s) declared in @shared/schema:\n` +
        missingTables.map((t) => `- ${t}`).join('\n') +
        `\nRun \`pnpm --filter @workspace/api-server run db:push\` (or a CREATE TABLE IF NOT EXISTS).`,
    ).toEqual([]);
  });
});
