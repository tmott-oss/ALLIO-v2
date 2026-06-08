import { eq } from "drizzle-orm";
import { users } from "../models/auth";

export interface AuthUser {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  wpUserId: string | null;
  wpRoles: string | null;
}

export interface UpsertSsoInput {
  wpUserId: string;
  email: string;
}

export interface UpsertLoginInput {
  wpUserId: string;
  email: string;
  firstName: string;
  wpRoles: string;
}

export interface UserRepository {
  findById(id: string): Promise<AuthUser | null>;
  findByEmail(email: string): Promise<AuthUser | null>;
  findByWpUserId(wpUserId: string): Promise<AuthUser | null>;
  upsertSsoUser(input: UpsertSsoInput): Promise<AuthUser>;
  upsertLoginUser(input: UpsertLoginInput): Promise<AuthUser>;
}

const SELECTED_COLUMNS = {
  id: users.id,
  email: users.email,
  firstName: users.firstName,
  lastName: users.lastName,
  wpUserId: users.wpUserId,
  wpRoles: users.wpRoles,
} as const;

type DrizzleLike = {
  select: (...args: any[]) => any;
  insert: (...args: any[]) => any;
  update: (...args: any[]) => any;
};

export function createDrizzleUserRepository(db: DrizzleLike): UserRepository {
  async function selectOne(where: any): Promise<AuthUser | null> {
    const rows = await db
      .select(SELECTED_COLUMNS)
      .from(users)
      .where(where)
      .limit(1);
    const row = rows[0];
    return row ? (row as AuthUser) : null;
  }

  async function findExisting(
    wpUserId: string,
    email: string,
  ): Promise<AuthUser | null> {
    return (
      (await selectOne(eq(users.wpUserId, wpUserId))) ??
      (await selectOne(eq(users.email, email)))
    );
  }

  return {
    findById: (id) => selectOne(eq(users.id, id)),
    findByEmail: (email) => selectOne(eq(users.email, email)),
    findByWpUserId: (wpUserId) => selectOne(eq(users.wpUserId, wpUserId)),

    async upsertSsoUser({ wpUserId, email }) {
      const existing = await findExisting(wpUserId, email);
      if (existing) {
        await db
          .update(users)
          .set({ wpUserId, email, updatedAt: new Date() })
          .where(eq(users.id, existing.id));
        return { ...existing, wpUserId, email };
      }
      const inserted = await db
        .insert(users)
        .values({
          email,
          firstName: "",
          lastName: "",
          wpUserId,
          wpRoles: JSON.stringify([]),
        })
        .returning(SELECTED_COLUMNS);
      return inserted[0] as AuthUser;
    },

    async upsertLoginUser({ wpUserId, email, firstName, wpRoles }) {
      const existing = await findExisting(wpUserId, email);
      if (existing) {
        await db
          .update(users)
          .set({
            wpUserId,
            email,
            firstName,
            wpRoles,
            updatedAt: new Date(),
          })
          .where(eq(users.id, existing.id));
        return { ...existing, wpUserId, email, firstName, wpRoles };
      }
      const inserted = await db
        .insert(users)
        .values({
          email,
          firstName,
          lastName: "",
          wpUserId,
          wpRoles,
        })
        .returning(SELECTED_COLUMNS);
      return inserted[0] as AuthUser;
    },
  };
}
