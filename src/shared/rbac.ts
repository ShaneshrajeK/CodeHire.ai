/**
 * Shared Role-Based Access Control (RBAC) constants and labels.
 *
 * Security enforcement ALWAYS happens on the backend in
 * src/server/modules/authorization/permissions.ts. These definitions keep
 * frontend navigation labels and backend permission checks synchronized.
 */

export type OrganizationType = 'college' | 'company';

export type OrganizationRole =
  | 'org_owner'
  | 'org_admin'
  | 'recruiter'
  | 'evaluator'
  | 'candidate';

export type MembershipStatus = 'active' | 'removed';

export type InvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';

export type Permission =
  | 'org:read'
  | 'org:update'
  | 'member:list'
  | 'member:invite'
  | 'member:update_role'
  | 'member:remove'
  | 'invitation:read'
  | 'invitation:revoke'
  | 'audit:read'
  | 'assessment:read'
  | 'assessment:write'
  | 'assessment:publish'
  | 'assessment:archive'
  | 'question:read'
  | 'question:write'
  | 'question:secrets_read'
  | 'evaluation:read'
  | 'evaluation:run'
  | 'ai:use'
  | 'platform:admin';

export const ORGANIZATION_ROLE_LABELS: Record<OrganizationRole, string> = {
  org_owner: 'Organization Owner',
  org_admin: 'Organization Admin',
  recruiter: 'Recruiter',
  evaluator: 'Evaluator',
  candidate: 'Candidate',
};

export const ORGANIZATION_TYPE_LABELS: Record<OrganizationType, string> = {
  college: 'College / University',
  company: 'Company',
};

export const ALL_ORGANIZATION_ROLES: OrganizationRole[] = [
  'org_owner',
  'org_admin',
  'recruiter',
  'evaluator',
  'candidate',
];

export const ORG_ROLE_PERMISSIONS: Record<OrganizationRole, ReadonlySet<Permission>> = {
  org_owner: new Set<Permission>([
    'org:read',
    'org:update',
    'member:list',
    'member:invite',
    'member:update_role',
    'member:remove',
    'invitation:read',
    'invitation:revoke',
    'audit:read',
    'assessment:read',
    'assessment:write',
    'assessment:publish',
    'assessment:archive',
    'question:read',
    'question:write',
    'question:secrets_read',
    'evaluation:read',
    'evaluation:run',
    'ai:use',
  ]),
  org_admin: new Set<Permission>([
    'org:read',
    'org:update',
    'member:list',
    'member:invite',
    'member:update_role',
    'member:remove',
    'invitation:read',
    'invitation:revoke',
    'audit:read',
    'assessment:read',
    'assessment:write',
    'assessment:publish',
    'assessment:archive',
    'question:read',
    'question:write',
    'question:secrets_read',
    'evaluation:read',
    'evaluation:run',
    'ai:use',
  ]),
  recruiter: new Set<Permission>([
    'org:read',
    'member:list',
    'member:invite',
    'invitation:read',
    'invitation:revoke',
    'assessment:read',
    'assessment:write',
    'assessment:publish',
    'assessment:archive',
    'question:read',
    'question:write',
    'question:secrets_read',
    'evaluation:read',
    'evaluation:run',
    'ai:use',
  ]),
  evaluator: new Set<Permission>([
    'org:read',
    'member:list',
    'assessment:read',
    'question:read',
    'evaluation:read',
    'evaluation:run',
    'ai:use',
  ]),
  candidate: new Set<Permission>(['org:read']),
};

/**
 * Roles that a given actor role is permitted to invite into an organization.
 */
export const INVITABLE_ROLES_BY_ACTOR: Record<OrganizationRole, OrganizationRole[]> = {
  org_owner: ['org_owner', 'org_admin', 'recruiter', 'evaluator', 'candidate'],
  org_admin: ['org_admin', 'recruiter', 'evaluator', 'candidate'],
  recruiter: ['evaluator', 'candidate'],
  evaluator: [],
  candidate: [],
};

export function hasRolePermission(
  role: OrganizationRole | null | undefined,
  permission: Permission,
  isPlatformAdmin = false,
): boolean {
  if (isPlatformAdmin) return true;
  if (permission === 'platform:admin') return false;
  if (!role) return false;
  return ORG_ROLE_PERMISSIONS[role].has(permission);
}
