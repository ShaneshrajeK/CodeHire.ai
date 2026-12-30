import { Router } from 'express';
import { writeAuditLog } from '../../db/audit.ts';
import {
  archiveAssessmentInOrg,
  assignQuestionsToDraft,
  createAssessment,
  getAssessmentDetailInOrg,
  getCandidatePreviewInOrg,
  listAssessments,
  publishAssessmentInOrg,
  updateDraftAssessment,
} from '../../db/assessments.ts';
import { listAttemptsForAssessmentInOrg } from '../../db/attempts.ts';
import {
  createBulkCandidateInvitations,
  createSingleCandidateInvitation,
  getCandidateInvitationByIdInOrg,
  listCandidateInvitationsInOrg,
  revokeCandidateInvitationInOrg,
} from '../../db/candidateInvitations.ts';
import {
  evaluateAttemptInOrg,
  getAssessmentScoringConfig,
  getAttemptEvaluationInOrg,
  listAssessmentEvaluationsInOrg,
  upsertAssessmentScoringConfig,
} from '../../db/evaluations.ts';
import {
  requireOrgPermission,
  type OrgAuthRequest,
} from '../../middleware/organization.ts';
import { hasRolePermission } from '../../shared/rbac.ts';
import {
  assessmentListQuerySchema,
  assignAssessmentQuestionsSchema,
  createAssessmentSchema,
  createBulkCandidateInvitationsSchema,
  createCandidateInvitationSchema,
  triggerAttemptEvaluationSchema,
  updateAssessmentSchema,
  updateScoringConfigSchema,
  uuidParamSchema,
} from '../../shared/schemas.ts';
import { AppError } from '../lib/errors.ts';
import { canRevokeInvitation } from '../modules/authorization/permissions.ts';

export const assessmentsRouter = Router({ mergeParams: true });

assessmentsRouter.get(
  '/',
  requireOrgPermission('assessment:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsed = assessmentListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_QUERY', 'Invalid assessment filter parameters.');
      }

      const items = await listAssessments({
        organizationId: req.orgContext!.organizationId,
        ...parsed.data,
      });
      res.status(200).json({ assessments: items });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'ASSESSMENT_LIST_FAILED', 'Unable to load assessments.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.post(
  '/',
  requireOrgPermission('assessment:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsed = createAssessmentSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid assessment payload.',
        );
      }

      const created = await createAssessment({
        ...parsed.data,
        organizationId: req.orgContext!.organizationId,
        creatorUserId: req.dbUser!.id,
      });

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'assessment.created',
        resourceType: 'assessment',
        resourceId: created.id,
        metadata: {
          type: created.type,
          durationMinutes: created.durationMinutes,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({ assessment: created });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'ASSESSMENT_CREATE_FAILED', 'Unable to create assessment.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.get(
  '/:assessmentId',
  requireOrgPermission('assessment:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const canReadSecrets = hasRolePermission(
        req.orgContext!.role,
        'question:secrets_read',
        req.dbUser!.isPlatformAdmin,
      );
      const wantSecrets = canReadSecrets && req.query['includeConfidential'] === 'true';

      const detail = await getAssessmentDetailInOrg(
        req.orgContext!.organizationId,
        parsedId.data,
        wantSecrets,
      );
      if (!detail) {
        throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found in this organization.');
      }

      res.status(200).json(detail);
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'ASSESSMENT_READ_FAILED', 'Unable to load assessment.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.get(
  '/:assessmentId/candidate-preview',
  requireOrgPermission('assessment:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const preview = await getCandidatePreviewInOrg(
        req.orgContext!.organizationId,
        parsedId.data,
      );
      if (!preview) {
        throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found in this organization.');
      }

      res.status(200).json(preview);
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'ASSESSMENT_PREVIEW_FAILED', 'Unable to load candidate preview.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.patch(
  '/:assessmentId',
  requireOrgPermission('assessment:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const parsed = updateAssessmentSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid assessment update payload.',
        );
      }

      const result = await updateDraftAssessment(
        req.orgContext!.organizationId,
        parsedId.data,
        parsed.data,
      );
      if (result.status !== 'OK') {
        if (result.status === 'NOT_FOUND') {
          throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found in this organization.');
        }
        throw new AppError(
          409,
          'ASSESSMENT_IMMUTABLE',
          'Only DRAFT assessments can be edited. Published snapshots are immutable.',
        );
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'assessment.updated',
        resourceType: 'assessment',
        resourceId: result.assessment.id,
        metadata: { updatedFields: Object.keys(parsed.data) },
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({ assessment: result.assessment });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'ASSESSMENT_UPDATE_FAILED', 'Unable to update assessment.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.put(
  '/:assessmentId/questions',
  requireOrgPermission('assessment:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const parsed = assignAssessmentQuestionsSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid question assignment payload.',
        );
      }

      const result = await assignQuestionsToDraft({
        organizationId: req.orgContext!.organizationId,
        assessmentId: parsedId.data,
        items: parsed.data.items,
      });

      if (result.status !== 'OK') {
        if (result.status === 'NOT_FOUND') {
          throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found in this organization.');
        }
        if (result.status === 'NOT_DRAFT') {
          throw new AppError(
            409,
            'ASSESSMENT_IMMUTABLE',
            'Cannot modify questions on a published or archived assessment.',
          );
        }
        if (result.status === 'INVALID_QUESTION') {
          throw new AppError(
            400,
            'INVALID_QUESTION_REFERENCE',
            'One or more questions do not belong to this organization.',
          );
        }
        throw new AppError(
          400,
          'QUESTION_TYPE_MISMATCH',
          'Assigned questions must match the assessment type (AI_CODING or MCQ).',
        );
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'assessment.questions_updated',
        resourceType: 'assessment',
        resourceId: parsedId.data,
        metadata: {
          questionCount: result.questionCount,
          totalMarks: result.totalMarks,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({
        totalMarks: result.totalMarks,
        questionCount: result.questionCount,
      });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'ASSESSMENT_ASSIGN_FAILED', 'Unable to update assigned questions.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.post(
  '/:assessmentId/publish',
  requireOrgPermission('assessment:publish'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const result = await publishAssessmentInOrg({
        organizationId: req.orgContext!.organizationId,
        assessmentId: parsedId.data,
        publisherUserId: req.dbUser!.id,
      });

      if (result.status !== 'OK') {
        if (result.status === 'NOT_FOUND') {
          throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found in this organization.');
        }
        if (result.status === 'NOT_DRAFT') {
          throw new AppError(409, 'ASSESSMENT_NOT_DRAFT', 'Only DRAFT assessments can be published.');
        }
        throw new AppError(400, result.status, result.message ?? 'Assessment is not ready to publish.');
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'assessment.published',
        resourceType: 'assessment',
        resourceId: result.assessment.id,
        metadata: {
          snapshotId: result.snapshotId,
          snapshotVersion: result.version,
          totalMarks: result.assessment.totalMarks,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({
        assessment: result.assessment,
        snapshotId: result.snapshotId,
        snapshotVersion: result.version,
      });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'ASSESSMENT_PUBLISH_FAILED', 'Unable to publish assessment.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.post(
  '/:assessmentId/archive',
  requireOrgPermission('assessment:archive'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const result = await archiveAssessmentInOrg(req.orgContext!.organizationId, parsedId.data);
      if (result.status !== 'OK') {
        if (result.status === 'NOT_FOUND') {
          throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found in this organization.');
        }
        throw new AppError(409, 'ASSESSMENT_ALREADY_ARCHIVED', 'Assessment is already archived.');
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'assessment.archived',
        resourceType: 'assessment',
        resourceId: result.assessment.id,
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({ assessment: result.assessment });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'ASSESSMENT_ARCHIVE_FAILED', 'Unable to archive assessment.', {
          cause: error,
        }),
      );
    }
  },
);

// =============================================================================
// MODULE 4 — RECRUITER CANDIDATE INVITATIONS & ATTEMPTS STATUS
// =============================================================================

assessmentsRouter.get(
  '/:assessmentId/invitations',
  requireOrgPermission('invitation:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const invitations = await listCandidateInvitationsInOrg(
        req.orgContext!.organizationId,
        parsedId.data,
      );
      res.status(200).json({ invitations });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'CANDIDATE_INVITE_LIST_FAILED', 'Unable to load candidate invitations.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.post(
  '/:assessmentId/invitations',
  requireOrgPermission('member:invite'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const parsed = createCandidateInvitationSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid candidate invitation payload.',
        );
      }

      const outcome = await createSingleCandidateInvitation({
        organizationId: req.orgContext!.organizationId,
        assessmentId: parsedId.data,
        email: parsed.data.email,
        invitedByUserId: req.dbUser!.id,
        expiresInDays: parsed.data.expiresInDays,
      });

      if (outcome.status !== 'OK') {
        if (outcome.status === 'ASSESSMENT_NOT_FOUND') {
          throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found in this organization.');
        }
        if (outcome.status === 'ASSESSMENT_NOT_PUBLISHED') {
          throw new AppError(
            409,
            'ASSESSMENT_NOT_PUBLISHED',
            'Only PUBLISHED assessments can issue candidate invitations.',
          );
        }
        if (outcome.status === 'ALREADY_ASSIGNED') {
          throw new AppError(
            409,
            'CANDIDATE_ALREADY_ASSIGNED',
            'This candidate is already assigned to this assessment.',
          );
        }
        throw new AppError(
          409,
          'DUPLICATE_ACTIVE_INVITATION',
          'An active pending invitation already exists for this candidate email.',
        );
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'candidate_invitation.created',
        resourceType: 'candidate_invitation',
        resourceId: outcome.result.invitation.id,
        metadata: {
          assessmentId: parsedId.data,
          candidateEmail: outcome.result.invitation.candidateEmail,
          expiresAt: outcome.result.invitation.expiresAt,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json(outcome.result);
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'CANDIDATE_INVITE_CREATE_FAILED', 'Unable to create candidate invitation.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.post(
  '/:assessmentId/invitations/bulk',
  requireOrgPermission('member:invite'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const parsed = createBulkCandidateInvitationsSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid bulk invitation payload.',
        );
      }

      const outcome = await createBulkCandidateInvitations({
        organizationId: req.orgContext!.organizationId,
        assessmentId: parsedId.data,
        emails: parsed.data.emails,
        invitedByUserId: req.dbUser!.id,
        expiresInDays: parsed.data.expiresInDays,
      });

      if (outcome.status !== 'OK') {
        if (outcome.status === 'ASSESSMENT_NOT_FOUND') {
          throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found in this organization.');
        }
        throw new AppError(
          409,
          'ASSESSMENT_NOT_PUBLISHED',
          'Only PUBLISHED assessments can issue candidate invitations.',
        );
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'candidate_invitation.bulk_created',
        resourceType: 'assessment',
        resourceId: parsedId.data,
        metadata: {
          requested: parsed.data.emails.length,
          created: outcome.createdCount,
          skipped: outcome.skippedCount,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({
        summary: {
          requested: parsed.data.emails.length,
          created: outcome.createdCount,
          skipped: outcome.skippedCount,
        },
        results: outcome.results,
      });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'CANDIDATE_INVITE_BULK_FAILED', 'Unable to process bulk invitations.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.delete(
  '/:assessmentId/invitations/:invitationId',
  requireOrgPermission('invitation:revoke'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedAssessmentId = uuidParamSchema.safeParse(req.params['assessmentId']);
      const parsedInviteId = uuidParamSchema.safeParse(req.params['invitationId']);
      if (!parsedAssessmentId.success || !parsedInviteId.success) {
        throw new AppError(400, 'INVALID_ID', 'Assessment ID and Invitation ID must be valid UUIDs.');
      }

      const orgId = req.orgContext!.organizationId;
      const existing = await getCandidateInvitationByIdInOrg(
        orgId,
        parsedAssessmentId.data,
        parsedInviteId.data,
      );
      if (!existing) {
        throw new AppError(404, 'INVITATION_NOT_FOUND', 'Candidate invitation not found.');
      }

      const decision = canRevokeInvitation(req.orgContext!.actor, existing.invitedByUserId);
      if (!decision.allowed) {
        throw new AppError(
          decision.statusCode,
          decision.code ?? 'FORBIDDEN_OWNERSHIP',
          decision.reason ?? 'You cannot revoke this invitation.',
        );
      }

      const revoked = await revokeCandidateInvitationInOrg(
        orgId,
        parsedAssessmentId.data,
        parsedInviteId.data,
      );
      if (!revoked) {
        throw new AppError(409, 'INVITATION_NOT_PENDING', 'Only pending invitations can be revoked.');
      }

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.dbUser!.id,
        action: 'candidate_invitation.revoked',
        resourceType: 'candidate_invitation',
        resourceId: existing.id,
        metadata: {
          assessmentId: parsedAssessmentId.data,
          candidateEmail: existing.candidateEmail,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({ invitation: revoked });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'CANDIDATE_INVITE_REVOKE_FAILED', 'Unable to revoke candidate invitation.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.get(
  '/:assessmentId/attempts',
  requireOrgPermission('assessment:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const attempts = await listAttemptsForAssessmentInOrg(
        req.orgContext!.organizationId,
        parsedId.data,
      );
      res.status(200).json({ attempts, serverTime: new Date().toISOString() });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'ATTEMPTS_LIST_FAILED', 'Unable to load assessment attempts.', {
          cause: error,
        }),
      );
    }
  },
);

// =============================================================================
// MODULE 6 — DETERMINISTIC EVALUATION & SCORING CONFIGURATION
// =============================================================================

assessmentsRouter.get(
  '/:assessmentId/scoring-config',
  requireOrgPermission('evaluation:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const config = await getAssessmentScoringConfig(
        req.orgContext!.organizationId,
        parsedId.data,
      );
      if (!config) {
        throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found in this organization.');
      }

      res.status(200).json({ scoringConfig: config });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'SCORING_CONFIG_READ_FAILED', 'Unable to load scoring configuration.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.put(
  '/:assessmentId/scoring-config',
  requireOrgPermission('assessment:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const parsed = updateScoringConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid scoring weights payload.',
        );
      }

      const saved = await upsertAssessmentScoringConfig({
        organizationId: req.orgContext!.organizationId,
        assessmentId: parsedId.data,
        config: parsed.data,
        updatedByUserId: req.dbUser!.id,
      });
      if (!saved) {
        throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found in this organization.');
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'assessment.scoring_config_updated',
        resourceType: 'assessment',
        resourceId: parsedId.data,
        metadata: saved as unknown as Record<string, unknown>,
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({ scoringConfig: saved });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'SCORING_CONFIG_UPDATE_FAILED', 'Unable to save scoring configuration.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.get(
  '/:assessmentId/evaluations',
  requireOrgPermission('evaluation:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['assessmentId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ASSESSMENT_ID', 'Assessment ID must be a valid UUID.');
      }

      const canReadSecrets = hasRolePermission(
        req.orgContext!.role,
        'question:secrets_read',
        req.dbUser!.isPlatformAdmin,
      );

      const list = await listAssessmentEvaluationsInOrg({
        organizationId: req.orgContext!.organizationId,
        assessmentId: parsedId.data,
        includeMcqSecrets: canReadSecrets,
      });
      if (!list) {
        throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found in this organization.');
      }

      res.status(200).json(list);
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'EVALUATIONS_LIST_FAILED', 'Unable to load assessment evaluations.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.get(
  '/:assessmentId/attempts/:attemptId/evaluation',
  requireOrgPermission('evaluation:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedAssessmentId = uuidParamSchema.safeParse(req.params['assessmentId']);
      const parsedAttemptId = uuidParamSchema.safeParse(req.params['attemptId']);
      if (!parsedAssessmentId.success || !parsedAttemptId.success) {
        throw new AppError(400, 'INVALID_ID', 'Assessment ID and Attempt ID must be valid UUIDs.');
      }

      const canReadSecrets = hasRolePermission(
        req.orgContext!.role,
        'question:secrets_read',
        req.dbUser!.isPlatformAdmin,
      );

      const evaluation = await getAttemptEvaluationInOrg({
        organizationId: req.orgContext!.organizationId,
        assessmentId: parsedAssessmentId.data,
        attemptId: parsedAttemptId.data,
        includeMcqSecrets: canReadSecrets,
      });
      if (!evaluation) {
        throw new AppError(404, 'EVALUATION_NOT_FOUND', 'Evaluation has not been generated yet.');
      }

      res.status(200).json({ evaluation });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'EVALUATION_READ_FAILED', 'Unable to load evaluation.', {
          cause: error,
        }),
      );
    }
  },
);

assessmentsRouter.post(
  '/:assessmentId/attempts/:attemptId/evaluate',
  requireOrgPermission('evaluation:run'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedAssessmentId = uuidParamSchema.safeParse(req.params['assessmentId']);
      const parsedAttemptId = uuidParamSchema.safeParse(req.params['attemptId']);
      if (!parsedAssessmentId.success || !parsedAttemptId.success) {
        throw new AppError(400, 'INVALID_ID', 'Assessment ID and Attempt ID must be valid UUIDs.');
      }

      const parsed = triggerAttemptEvaluationSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid evaluation request payload.',
        );
      }

      const canReadSecrets = hasRolePermission(
        req.orgContext!.role,
        'question:secrets_read',
        req.dbUser!.isPlatformAdmin,
      );

      const outcome = await evaluateAttemptInOrg({
        organizationId: req.orgContext!.organizationId,
        assessmentId: parsedAssessmentId.data,
        attemptId: parsedAttemptId.data,
        evaluatorUserId: req.dbUser!.id,
        executionMode: parsed.data.executionMode,
        includeMcqSecretsInResponse: canReadSecrets,
      });

      if (outcome.status !== 'OK') {
        if (outcome.status === 'NOT_FOUND') {
          throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Assessment attempt not found.');
        }
        if (outcome.status === 'EXECUTION_PROVIDER_UNAVAILABLE') {
          throw new AppError(503, outcome.status, outcome.message);
        }
        if (outcome.status === 'MOCK_DISABLED_IN_PRODUCTION') {
          throw new AppError(403, outcome.status, outcome.message);
        }
        throw new AppError(409, outcome.status, outcome.message);
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: outcome.evaluation.isMock
          ? 'attempt.evaluated_mock_simulation'
          : 'attempt.evaluated_deterministic',
        resourceType: 'attempt_evaluation',
        resourceId: outcome.evaluation.id,
        metadata: {
          attemptId: parsedAttemptId.data,
          assessmentId: parsedAssessmentId.data,
          roundType: outcome.evaluation.roundType,
          authority: outcome.evaluation.authority,
          isMock: outcome.evaluation.isMock,
          scoreEarned: outcome.evaluation.scoreEarned,
          maxScore: outcome.evaluation.maxScore,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({ evaluation: outcome.evaluation });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'EVALUATION_RUN_FAILED', 'Unable to evaluate assessment attempt.', {
          cause: error,
        }),
      );
    }
  },
);
