import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { auditLogs, users } from './schema.ts';
import type { AuditLogDto } from '../shared/types.ts';

const REDACTED_META_KEY = /(password|secret|token|hash|apikey|api_key|authorization)/i;

function sanitizeAuditMetadata(
  metadata?: Record<string, unknown>,
): Record<string, unknown> | null {
  if (!metadata) return null;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    clean[key] = REDACTED_META_KEY.test(key) ? '[REDACTED]' : value;
  }
  return clean;
}

export async function writeAuditLog(entry: {
  organizationId?: string | null;
  actorUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      organizationId: entry.organizationId ?? null,
      actorUserId: entry.actorUserId ?? null,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? null,
      metadata: sanitizeAuditMetadata(entry.metadata),
      ipAddress: entry.ipAddress ?? null,
    });
  } catch (error) {
    console.error('Audit log write failed:', error);
  }
}

export async function listOrganizationAuditLogs(
  organizationId: string,
  limit = 25,
  offset = 0,
): Promise<AuditLogDto[]> {
  try {
    const rows = await db
      .select({
        id: auditLogs.id,
        organizationId: auditLogs.organizationId,
        actorUserId: auditLogs.actorUserId,
        actorEmail: users.email,
        action: auditLogs.action,
        resourceType: auditLogs.resourceType,
        resourceId: auditLogs.resourceId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(eq(auditLogs.organizationId, organizationId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset);

    return rows.map((row) => ({
      id: row.id,
      organizationId: row.organizationId,
      actorUserId: row.actorUserId,
      actorEmail: row.actorEmail ?? null,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      metadata: row.metadata ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database audit log query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
