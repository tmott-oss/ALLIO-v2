import { eq, sql } from "drizzle-orm";
import { memberProfiles } from "../schema";

export interface MemberProfileLookup {
  id: string;
  email: string | null;
}

export interface MemberProfileAddresses {
  billing: unknown | null;
  shipping: unknown | null;
}

export interface MemberProfileUpdate {
  firstName?: string;
  lastName?: string;
  email?: string;
}

export type AddressKind = "billing" | "shipping";

export interface MemberProfileRepository {
  findByEmail(email: string): Promise<MemberProfileLookup | null>;
  updateContact(
    userId: string,
    update: MemberProfileUpdate,
  ): Promise<boolean>;
  getAddresses(userId: string): Promise<MemberProfileAddresses>;
  saveAddress(
    userId: string,
    kind: AddressKind,
    address: unknown,
  ): Promise<void>;
}

type DrizzleLike = {
  select: (...args: any[]) => any;
  update: (...args: any[]) => any;
};

export function createDrizzleMemberProfileRepository(
  db: DrizzleLike,
): MemberProfileRepository {
  return {
    async findByEmail(email) {
      const trimmed = email.trim();
      const rows = await db
        .select({ id: memberProfiles.id, email: memberProfiles.email })
        .from(memberProfiles)
        .where(
          sql`LOWER(${memberProfiles.email}) = LOWER(${trimmed})`,
        )
        .limit(1);
      const row = rows[0];
      return row ? (row as MemberProfileLookup) : null;
    },

    async updateContact(userId, update) {
      const set: Record<string, unknown> = {};
      if (update.firstName !== undefined) set.firstName = update.firstName;
      if (update.lastName !== undefined) set.lastName = update.lastName;
      if (update.email !== undefined) set.email = update.email;
      if (Object.keys(set).length === 0) return false;
      set.updatedAt = new Date();
      await db
        .update(memberProfiles)
        .set(set)
        .where(eq(memberProfiles.userId, userId));
      return true;
    },

    async getAddresses(userId) {
      const rows = await db
        .select({
          billing: sql<unknown>`${memberProfiles.metadata}->'billing_address'`,
          shipping: sql<unknown>`${memberProfiles.metadata}->'shipping_address'`,
        })
        .from(memberProfiles)
        .where(eq(memberProfiles.userId, userId))
        .limit(1);
      const row = rows[0];
      if (!row) return { billing: null, shipping: null };
      return {
        billing: row.billing ?? null,
        shipping: row.shipping ?? null,
      };
    },

    async saveAddress(userId, kind, address) {
      const metaKey =
        kind === "billing" ? "billing_address" : "shipping_address";
      const json = JSON.stringify(address);
      await db
        .update(memberProfiles)
        .set({
          metadata: sql`COALESCE(${memberProfiles.metadata}, '{}'::jsonb) || jsonb_build_object(${metaKey}, ${json}::jsonb)`,
          updatedAt: new Date(),
        })
        .where(eq(memberProfiles.userId, userId));
    },
  };
}

