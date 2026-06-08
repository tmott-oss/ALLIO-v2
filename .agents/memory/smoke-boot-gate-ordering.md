---
name: smoke-boot gate runs vitest BEFORE boot
description: Why a boot-time DB ensure in index.ts does not fix a failing vitest test, and where the test-time ensure must live.
---

# smoke-boot gate phase order

The `api-server:smoke-boot` validation runs three phases in sequence:
`pnpm ... test  &&  pnpm ... build  &&  pnpm ... smoke:boot`.
So **vitest runs first**, against the live dev/CI DB, *before* the server is
ever built or booted.

**Why this bites:** boot-time DDL ensures (the `ALTER TABLE/TYPE ... IF NOT
EXISTS` block in `artifacts/api-server/src/index.ts`) only run when the server
boots — i.e. in the `smoke:boot` phase, the LAST step. They do **nothing** for
the `test` phase. A vitest integration test that INSERTs a value the live DB's
schema/enum lacks (e.g. a `sentinel_notification_type` enum missing
`industry_intel`/`daily_digest`) fails before the boot ensure ever runs.

**How to apply:** when a vitest test depends on a DB schema/enum value that may
have drifted out of the dev/CI DB, add an idempotent ensure to the vitest setup
file `artifacts/api-server/src/test-setup.ts` (registered via `setupFiles` in
`vitest.config.ts`), NOT only to the index.ts boot block. Keep the boot-time
ensure too (for runtime/prod correctness), but the test-time ensure is what
makes the `test` phase pass. `ALTER TYPE ... ADD VALUE` must run in autocommit
(can't be in a txn block); `db.execute` does that.
