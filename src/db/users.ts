import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users, type UserRecord } from './schema.ts';
import { env } from '../server/config/env.ts';

function getPlatformAdminEmailAllowlist(): Set<string> {
  const raw = env.PLATFORM_ADMIN_EMAILS ?? '';
  return new Set(
    raw
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0),
  );
}

/**
 * Atomically synchronize a verified Firebase Auth identity with PostgreSQL.
 * Platform Admin elevation only occurs server-side when the verified Firebase email
 * matches PLATFORM_ADMIN_EMAILS — never from client-supplied fields.
 */
export async function syncFirebaseUser(params: {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string | null;
  avatarUrl?: string | null;
}): Promise<UserRecord> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const allowlist = getPlatformAdminEmailAllowlist();
  const shouldGrantPlatformAdmin =
    params.emailVerified && allowlist.has(normalizedEmail);

  try {
    const existingRows = await db
      .select()
      .from(users)
      .where(eq(users.uid, params.uid))
      .limit(1);

    const existing = existingRows[0];
    const now = new Date();

    if (existing) {
      const updatedRows = await db
        .update(users)
        .set({
          email: normalizedEmail,
          emailVerified: params.emailVerified,
          displayName: existing.displayName ?? params.displayName ?? null,
          avatarUrl: params.avatarUrl ?? existing.avatarUrl ?? null,
          isPlatformAdmin: existing.isPlatformAdmin || shouldGrantPlatformAdmin,
          updatedAt: now,
        })
        .where(eq(users.id, existing.id))
        .returning();
      return updatedRows[0];
    }

    const insertedRows = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: normalizedEmail,
        displayName: params.displayName ?? null,
        avatarUrl: params.avatarUrl ?? null,
        emailVerified: params.emailVerified,
        isPlatformAdmin: shouldGrantPlatformAdmin,
        onboardingCompleted: false,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          emailVerified: params.emailVerified,
          avatarUrl: params.avatarUrl ?? null,
          updatedAt: now,
        },
      })
      .returning();

    return insertedRows[0];
  } catch (error) {
    console.error('Database user sync failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getUserById(userId: string): Promise<UserRecord | null> {
  try {
    const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database user lookup failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateUserProfile(
  userId: string,
  updates: { displayName?: string; onboardingCompleted?: boolean },
): Promise<UserRecord | null> {
  try {
    const patch: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (updates.displayName !== undefined) {
      patch.displayName = updates.displayName;
    }
    if (updates.onboardingCompleted !== undefined) {
      patch.onboardingCompleted = updates.onboardingCompleted;
    }

    const rows = await db
      .update(users)
      .set(patch)
      .where(eq(users.id, userId))
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database profile update failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
