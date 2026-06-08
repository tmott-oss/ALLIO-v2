import { and, eq, gt } from "drizzle-orm";
import { passwordResetTokens } from "../schema";

export interface PasswordResetTokenLookup {
  userId: string;
}

export interface PasswordResetTokenRepository {
  upsert(userId: string, token: string, expiresAt: Date): Promise<void>;
  findValid(token: string): Promise<PasswordResetTokenLookup | null>;
  deleteByToken(token: string): Promise<void>;
}

type DrizzleLike = {
  select: (...args: any[]) => any;
  insert: (...args: any[]) => any;
  update: (...args: any[]) => any;
  delete: (...args: any[]) => any;
};

export function createDrizzlePasswordResetTokenRepository(
  db: DrizzleLike,
): PasswordResetTokenRepository {
  return {
    async upsert(userId, token, expiresAt) {
      await db
        .insert(passwordResetTokens)
        .values({ userId, token, expiresAt })
        .onConflictDoUpdate({
          target: passwordResetTokens.userId,
          set: { token, expiresAt },
        });
    },

    async findValid(token) {
      const rows = await db
        .select({ userId: passwordResetTokens.userId })
        .from(passwordResetTokens)
        .where(
          and(
            eq(passwordResetTokens.token, token),
            gt(passwordResetTokens.expiresAt, new Date()),
          ),
        )
        .limit(1);
      const row = rows[0];
      return row ? (row as PasswordResetTokenLookup) : null;
    },

    async deleteByToken(token) {
      await db
        .delete(passwordResetTokens)
        .where(eq(passwordResetTokens.token, token));
    },
  };
}
