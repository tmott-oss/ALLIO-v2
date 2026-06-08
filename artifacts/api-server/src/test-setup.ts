import { ensureEnumValues } from "./ensure-enums";

// The `test` step of the smoke-boot gate runs vitest BEFORE the server ever
// boots, so the boot-time enum ensures in src/index.ts have not run yet. A
// dev/CI database provisioned before new enum values were added to the schema
// would reject INSERTs with `invalid input value for enum`.
//
// Generalized fix: iterate over every `pgEnum` in @shared/schema and add any
// values the live DB is missing (idempotently, in autocommit). This replaces
// the old hardcoded single-enum ensure list — new values are picked up
// automatically without touching this file.
await ensureEnumValues((message) => console.warn(`[test-setup] ${message}`));
