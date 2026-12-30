import type { NextFunction, Response } from 'express';
import { getActiveMembership, getOrganizationById } from '../db/organizations.ts';
import type { OrganizationRole, Permission } from '../shared/rbac.ts';
import { uuidParamSchema } from '../shared/schemas.ts';
import {
  evaluateOrgPermission,
  type AuthorizationActor,
} from '../server/modules/authorization/permissions.ts';
import type { AuthRequest } from './auth.ts';

export interface OrgContext {
  organizationId: string;
  role: OrganizationRole | null;
  membershipId: string | null;
  actor: AuthorizationActor;
}

export interface OrgAuthRequest extends AuthRequest {
  orgContext?: OrgContext;
}

/**
 * Enforces strict tenant isolation on `/api/organizations/:orgId/*`.
 * Validates `:orgId` is a UUID and confirms active membership (or Platform Admin).
 */
export const requireOrgMembership = async (
  req: OrgAuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  if (!req.dbUser) {
    res.status(401).json({
      error: {
        code: 'AUTH_REQUIRED',
        message: 'Authentication required.',
      },
    });
    return;
  }

  const parsedId = uuidParamSchema.safeParse(req.params['orgId']);
  if (!parsedId.success) {
    res.status(400).json({
      error: {
        code: 'INVALID_ORG_ID',
        message: 'Organization identifier must be a valid UUID.',
      },
    });
    return;
  }

  const organizationId = parsedId.data;

  try {
    const org = await getOrganizationById(organizationId);
    if (!org) {
      res.status(404).json({
        error: {
          code: 'ORG_NOT_FOUND',
          message: 'Organization not found.',
        },
      });
      return;
    }

    const membership = await getActiveMembership(organizationId, req.dbUser.id);
    if (!membership && !req.dbUser.isPlatformAdmin) {
      res.status(403).json({
        error: {
          code: 'ORG_ACCESS_DENIED',
          message: 'You do not have access to this organization.',
        },
      });
      return;
    }

    req.orgContext = {
      organizationId,
      role: membership ? membership.role : null,
      membershipId: membership ? membership.id : null,
      actor: {
        userId: req.dbUser.id,
        isPlatformAdmin: req.dbUser.isPlatformAdmin,
        orgRole: membership ? membership.role : null,
      },
    };
    next();
  } catch {
    res.status(500).json({
      error: {
        code: 'ORG_CONTEXT_ERROR',
        message: 'Unable to verify organization membership.',
      },
    });
  }
};

export function requireOrgPermission(permission: Permission) {
  return (req: OrgAuthRequest, res: Response, next: NextFunction): void => {
    if (!req.orgContext) {
      res.status(403).json({
        error: {
          code: 'ORG_ACCESS_DENIED',
          message: 'Organization membership context is required.',
        },
      });
      return;
    }

    const decision = evaluateOrgPermission(req.orgContext.actor, permission);
    if (!decision.allowed) {
      res.status(decision.statusCode).json({
        error: {
          code: decision.code ?? 'FORBIDDEN',
          message: decision.reason ?? 'You do not have permission to perform this action.',
        },
      });
      return;
    }
    next();
  };
}

export const requirePlatformAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.dbUser) {
    res.status(401).json({
      error: {
        code: 'AUTH_REQUIRED',
        message: 'Authentication required.',
      },
    });
    return;
  }
  if (!req.dbUser.isPlatformAdmin) {
    res.status(403).json({
      error: {
        code: 'PLATFORM_ADMIN_REQUIRED',
        message: 'Platform Administrator privileges are required for this endpoint.',
      },
    });
    return;
  }
  next();
};
