import { and, count, desc, eq, gt } from 'drizzle-orm';
import { db } from './index.ts';
import {
  organizationInvitations,
  organizationMemberships,
  organizations,
  users,
  type OrganizationInvitationRecord,
  type OrganizationMembershipRecord,
  type OrganizationRecord,
} from './schema.ts';
import type { OrganizationRole, OrganizationType } from '../shared/rbac.ts';
import type {
  OrganizationInvitationDto,
  OrganizationMemberDto,
  OrganizationSummaryDto,
  PlatformOverviewResponse,
  UserMembershipDto,
} from '../shared/types.ts';
import {
  generateInvitationToken,
  hashInvitationToken,
} from '../server/modules/authorization/permissions.ts';

function toOrgDto(row: OrganizationRecord): OrganizationSummaryDto {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    type: row.type,
    description: row.description,
    website: row.website,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toInvitationDto(row: OrganizationInvitationRecord): OrganizationInvitationDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    email: row.email,
    role: row.role,
    status: row.status,
    invitedByUserId: row.invitedByUserId,
    expiresAt: row.expiresAt.toISOString(),
    acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listUserMemberships(userId: string): Promise<UserMembershipDto[]> {
  try {
    const rows = await db
      .select({
        membershipId: organizationMemberships.id,
        organizationId: organizationMemberships.organizationId,
        role: organizationMemberships.role,
        status: organizationMemberships.status,
        joinedAt: organizationMemberships.joinedAt,
        org: organizations,
      })
      .from(organizationMemberships)
      .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
      .where(
        and(
          eq(organizationMemberships.userId, userId),
          eq(organizationMemberships.status, 'active'),
        ),
      )
      .orderBy(desc(organizationMemberships.joinedAt));

    return rows.map((row) => ({
      membershipId: row.membershipId,
      organizationId: row.organizationId,
      role: row.role,
      status: row.status,
      joinedAt: row.joinedAt.toISOString(),
      organization: toOrgDto(row.org),
    }));
  } catch (error) {
    console.error('Database membership list failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getActiveMembership(
  organizationId: string,
  userId: string,
): Promise<OrganizationMembershipRecord | null> {
  try {
    const rows = await db
      .select()
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.userId, userId),
          eq(organizationMemberships.status, 'active'),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database active membership lookup failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getOrganizationById(
  organizationId: string,
): Promise<OrganizationSummaryDto | null> {
  try {
    const rows = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    return rows[0] ? toOrgDto(rows[0]) : null;
  } catch (error) {
    console.error('Database organization lookup failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createOrganizationWithOwner(params: {
  name: string;
  slug: string;
  type: OrganizationType;
  description?: string;
  website?: string;
  creatorUserId: string;
}): Promise<{ organization: OrganizationSummaryDto; membership: OrganizationMembershipRecord }> {
  try {
    return await db.transaction(async (tx) => {
      const [createdOrg] = await tx
        .insert(organizations)
        .values({
          name: params.name,
          slug: params.slug,
          type: params.type,
          description: params.description && params.description.length > 0 ? params.description : null,
          website: params.website && params.website.length > 0 ? params.website : null,
          createdByUserId: params.creatorUserId,
        })
        .returning();

      const [membership] = await tx
        .insert(organizationMemberships)
        .values({
          organizationId: createdOrg.id,
          userId: params.creatorUserId,
          role: 'org_owner',
          status: 'active',
        })
        .returning();

      return { organization: toOrgDto(createdOrg), membership };
    });
  } catch (error: unknown) {
    const pgCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : undefined;
    const causeCode =
      typeof error === 'object' &&
      error !== null &&
      'cause' in error &&
      typeof (error as { cause?: unknown }).cause === 'object' &&
      (error as { cause?: unknown }).cause !== null &&
      'code' in (error as { cause: { code?: unknown } }).cause
        ? String((error as { cause: { code?: unknown } }).cause.code)
        : undefined;

    if (pgCode === '23505' || causeCode === '23505') {
      throw new Error('DUPLICATE_SLUG', { cause: error });
    }
    console.error('Database create organization failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateOrganization(
  organizationId: string,
  updates: {
    name?: string;
    type?: OrganizationType;
    description?: string | null;
    website?: string | null;
  },
): Promise<OrganizationSummaryDto | null> {
  try {
    const patch: Partial<typeof organizations.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (updates.name !== undefined) patch.name = updates.name;
    if (updates.type !== undefined) patch.type = updates.type;
    if (updates.description !== undefined) {
      patch.description = updates.description && updates.description.length > 0 ? updates.description : null;
    }
    if (updates.website !== undefined) {
      patch.website = updates.website && updates.website.length > 0 ? updates.website : null;
    }

    const rows = await db
      .update(organizations)
      .set(patch)
      .where(eq(organizations.id, organizationId))
      .returning();

    return rows[0] ? toOrgDto(rows[0]) : null;
  } catch (error) {
    console.error('Database organization update failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listOrganizationMembers(
  organizationId: string,
): Promise<OrganizationMemberDto[]> {
  try {
    const rows = await db
      .select({
        membershipId: organizationMemberships.id,
        userId: users.id,
        email: users.email,
        displayName: users.displayName,
        emailVerified: users.emailVerified,
        role: organizationMemberships.role,
        status: organizationMemberships.status,
        joinedAt: organizationMemberships.joinedAt,
      })
      .from(organizationMemberships)
      .innerJoin(users, eq(organizationMemberships.userId, users.id))
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.status, 'active'),
        ),
      )
      .orderBy(organizationMemberships.joinedAt);

    return rows.map((row) => ({
      membershipId: row.membershipId,
      userId: row.userId,
      email: row.email,
      displayName: row.displayName,
      emailVerified: row.emailVerified,
      role: row.role,
      status: row.status,
      joinedAt: row.joinedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database list members failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getMembershipByIdInOrg(
  organizationId: string,
  membershipId: string,
): Promise<OrganizationMembershipRecord | null> {
  try {
    const rows = await db
      .select()
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.id, membershipId),
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.status, 'active'),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database membership lookup failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function countActiveOwners(organizationId: string): Promise<number> {
  try {
    const rows = await db
      .select({ value: count() })
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.role, 'org_owner'),
          eq(organizationMemberships.status, 'active'),
        ),
      );
    return Number(rows[0]?.value ?? 0);
  } catch (error) {
    console.error('Database owner count failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateMembershipRole(
  organizationId: string,
  membershipId: string,
  role: OrganizationRole,
): Promise<OrganizationMembershipRecord | null> {
  try {
    const rows = await db
      .update(organizationMemberships)
      .set({ role, updatedAt: new Date() })
      .where(
        and(
          eq(organizationMemberships.id, membershipId),
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.status, 'active'),
        ),
      )
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database update membership role failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function removeMembership(
  organizationId: string,
  membershipId: string,
): Promise<OrganizationMembershipRecord | null> {
  try {
    const rows = await db
      .update(organizationMemberships)
      .set({ status: 'removed', updatedAt: new Date() })
      .where(
        and(
          eq(organizationMemberships.id, membershipId),
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.status, 'active'),
        ),
      )
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database remove membership failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listOrganizationInvitations(
  organizationId: string,
): Promise<OrganizationInvitationDto[]> {
  try {
    const rows = await db
      .select()
      .from(organizationInvitations)
      .where(eq(organizationInvitations.organizationId, organizationId))
      .orderBy(desc(organizationInvitations.createdAt));

    const now = Date.now();
    return rows.map((row) => {
      const dto = toInvitationDto(row);
      if (dto.status === 'pending' && row.expiresAt.getTime() < now) {
        dto.status = 'expired';
      }
      return dto;
    });
  } catch (error) {
    console.error('Database list invitations failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createOrganizationInvitation(params: {
  organizationId: string;
  email: string;
  role: OrganizationRole;
  invitedByUserId: string;
  expiresInDays: number;
}): Promise<{ invitation: OrganizationInvitationDto; rawToken: string }> {
  const { rawToken, tokenHash } = generateInvitationToken();
  const expiresAt = new Date(Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000);

  try {
    const [row] = await db
      .insert(organizationInvitations)
      .values({
        organizationId: params.organizationId,
        email: params.email.trim().toLowerCase(),
        role: params.role,
        tokenHash,
        status: 'pending',
        invitedByUserId: params.invitedByUserId,
        expiresAt,
      })
      .returning();

    return { invitation: toInvitationDto(row), rawToken };
  } catch (error) {
    console.error('Database create invitation failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getInvitationByIdInOrg(
  organizationId: string,
  invitationId: string,
): Promise<OrganizationInvitationRecord | null> {
  try {
    const rows = await db
      .select()
      .from(organizationInvitations)
      .where(
        and(
          eq(organizationInvitations.id, invitationId),
          eq(organizationInvitations.organizationId, organizationId),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database invitation lookup failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function revokeOrganizationInvitation(
  organizationId: string,
  invitationId: string,
): Promise<OrganizationInvitationDto | null> {
  try {
    const rows = await db
      .update(organizationInvitations)
      .set({ status: 'revoked', updatedAt: new Date() })
      .where(
        and(
          eq(organizationInvitations.id, invitationId),
          eq(organizationInvitations.organizationId, organizationId),
          eq(organizationInvitations.status, 'pending'),
        ),
      )
      .returning();
    return rows[0] ? toInvitationDto(rows[0]) : null;
  } catch (error) {
    console.error('Database revoke invitation failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function acceptInvitationByToken(params: {
  rawToken: string;
  userId: string;
  userEmail: string;
}): Promise<
  | {
      ok: true;
      organizationId: string;
      role: OrganizationRole;
      invitationId: string;
      membershipId: string;
    }
  | { ok: false; code: 'INVALID_TOKEN' | 'EXPIRED' | 'EMAIL_MISMATCH'; message: string }
> {
  const tokenHash = hashInvitationToken(params.rawToken);
  const normalizedEmail = params.userEmail.trim().toLowerCase();
  const now = new Date();

  try {
    return await db.transaction(async (tx) => {
      const inviteRows = await tx
        .select()
        .from(organizationInvitations)
        .where(
          and(
            eq(organizationInvitations.tokenHash, tokenHash),
            eq(organizationInvitations.status, 'pending'),
          ),
        )
        .limit(1);

      const invite = inviteRows[0];
      if (!invite) {
        return {
          ok: false as const,
          code: 'INVALID_TOKEN' as const,
          message: 'Invitation token is invalid or has already been used or revoked.',
        };
      }

      if (invite.expiresAt.getTime() <= now.getTime()) {
        await tx
          .update(organizationInvitations)
          .set({ status: 'expired', updatedAt: now })
          .where(eq(organizationInvitations.id, invite.id));

        return {
          ok: false as const,
          code: 'EXPIRED' as const,
          message: 'This invitation has expired.',
        };
      }

      if (invite.email.toLowerCase() !== normalizedEmail) {
        return {
          ok: false as const,
          code: 'EMAIL_MISMATCH' as const,
          message: 'This invitation was issued for a different email address.',
        };
      }

      const activeCheck = await tx
        .select()
        .from(organizationInvitations)
        .where(
          and(
            eq(organizationInvitations.id, invite.id),
            eq(organizationInvitations.status, 'pending'),
            gt(organizationInvitations.expiresAt, now),
          ),
        )
        .limit(1);

      if (!activeCheck[0]) {
        return {
          ok: false as const,
          code: 'INVALID_TOKEN' as const,
          message: 'Invitation is no longer valid.',
        };
      }

      const [membership] = await tx
        .insert(organizationMemberships)
        .values({
          organizationId: invite.organizationId,
          userId: params.userId,
          role: invite.role,
          status: 'active',
          invitedByUserId: invite.invitedByUserId,
          joinedAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [organizationMemberships.organizationId, organizationMemberships.userId],
          set: {
            role: invite.role,
            status: 'active',
            updatedAt: now,
          },
        })
        .returning();

      await tx
        .update(organizationInvitations)
        .set({
          status: 'accepted',
          acceptedByUserId: params.userId,
          acceptedAt: now,
          updatedAt: now,
        })
        .where(eq(organizationInvitations.id, invite.id));

      return {
        ok: true as const,
        organizationId: invite.organizationId,
        role: invite.role,
        invitationId: invite.id,
        membershipId: membership.id,
      };
    });
  } catch (error) {
    console.error('Database accept invitation failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getPlatformOverview(): Promise<PlatformOverviewResponse> {
  try {
    const [userCountRow] = await db.select({ value: count() }).from(users);
    const [orgCountRow] = await db.select({ value: count() }).from(organizations);
    const [collegeCountRow] = await db
      .select({ value: count() })
      .from(organizations)
      .where(eq(organizations.type, 'college'));
    const [companyCountRow] = await db
      .select({ value: count() })
      .from(organizations)
      .where(eq(organizations.type, 'company'));
    const [membershipCountRow] = await db
      .select({ value: count() })
      .from(organizationMemberships)
      .where(eq(organizationMemberships.status, 'active'));

    const allOrgs = await db
      .select()
      .from(organizations)
      .orderBy(desc(organizations.createdAt))
      .limit(100);

    const memberCounts = await db
      .select({
        organizationId: organizationMemberships.organizationId,
        activeMemberCount: count(),
      })
      .from(organizationMemberships)
      .where(eq(organizationMemberships.status, 'active'))
      .groupBy(organizationMemberships.organizationId);

    const countMap = new Map<string, number>();
    for (const row of memberCounts) {
      countMap.set(row.organizationId, Number(row.activeMemberCount));
    }

    return {
      totals: {
        users: Number(userCountRow?.value ?? 0),
        organizations: Number(orgCountRow?.value ?? 0),
        colleges: Number(collegeCountRow?.value ?? 0),
        companies: Number(companyCountRow?.value ?? 0),
        activeMemberships: Number(membershipCountRow?.value ?? 0),
      },
      organizations: allOrgs.map((org) => ({
        ...toOrgDto(org),
        activeMemberCount: countMap.get(org.id) ?? 0,
      })),
    };
  } catch (error) {
    console.error('Database platform overview failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
