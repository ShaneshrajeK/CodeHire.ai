import { Router } from 'express';
import { writeAuditLog } from '../../db/audit.ts';
import {
  createQuestion,
  deleteQuestionIfEligible,
  getQuestionDetailInOrg,
  listQuestions,
  listQuestionTopics,
  updateQuestionInOrg,
} from '../../db/questions.ts';
import {
  requireOrgPermission,
  type OrgAuthRequest,
} from '../../middleware/organization.ts';
import { hasRolePermission } from '../../shared/rbac.ts';
import {
  createQuestionSchema,
  questionListQuerySchema,
  uuidParamSchema,
} from '../../shared/schemas.ts';
import { AppError } from '../lib/errors.ts';
import { toPublicQuestionDetail } from '../modules/assessments/projections.ts';

export const questionsRouter = Router({ mergeParams: true });

questionsRouter.get(
  '/topics',
  requireOrgPermission('question:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const topics = await listQuestionTopics(req.orgContext!.organizationId);
      res.status(200).json({ topics });
    } catch (error) {
      next(new AppError(500, 'TOPICS_LIST_FAILED', 'Unable to load topics.', { cause: error }));
    }
  },
);

questionsRouter.get(
  '/',
  requireOrgPermission('question:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsed = questionListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_QUERY', 'Invalid question filter parameters.');
      }

      const items = await listQuestions({
        organizationId: req.orgContext!.organizationId,
        ...parsed.data,
      });
      res.status(200).json({ questions: items });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'QUESTION_LIST_FAILED', 'Unable to load question bank.', { cause: error }),
      );
    }
  },
);

questionsRouter.get(
  '/:questionId',
  requireOrgPermission('question:read'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['questionId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_QUESTION_ID', 'Question ID must be a valid UUID.');
      }

      const canReadSecrets = hasRolePermission(
        req.orgContext!.role,
        'question:secrets_read',
        req.dbUser!.isPlatformAdmin,
      );
      const wantSecrets = canReadSecrets && req.query['includeConfidential'] !== 'false';

      const detail = await getQuestionDetailInOrg(
        req.orgContext!.organizationId,
        parsedId.data,
        wantSecrets,
      );
      if (!detail) {
        throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found in this organization.');
      }

      res.status(200).json({
        question: wantSecrets ? detail : toPublicQuestionDetail(detail),
      });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'QUESTION_READ_FAILED', 'Unable to load question.', { cause: error }),
      );
    }
  },
);

questionsRouter.post(
  '/',
  requireOrgPermission('question:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsed = createQuestionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid question payload.',
        );
      }

      const created = await createQuestion({
        ...parsed.data,
        organizationId: req.orgContext!.organizationId,
        creatorUserId: req.dbUser!.id,
      });

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'question.created',
        resourceType: 'question',
        resourceId: created.id,
        metadata: {
          type: created.type,
          topic: created.topic,
          difficulty: created.difficulty,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({ question: created });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'QUESTION_CREATE_FAILED', 'Unable to create question.', { cause: error }),
      );
    }
  },
);

questionsRouter.patch(
  '/:questionId',
  requireOrgPermission('question:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['questionId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_QUESTION_ID', 'Question ID must be a valid UUID.');
      }

      const parsed = createQuestionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid question update payload.',
        );
      }

      const updated = await updateQuestionInOrg(req.orgContext!.organizationId, parsedId.data, {
        ...parsed.data,
        organizationId: req.orgContext!.organizationId,
        creatorUserId: req.dbUser!.id,
      });

      if (!updated) {
        throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found in this organization.');
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'question.updated',
        resourceType: 'question',
        resourceId: updated.id,
        metadata: {
          type: updated.type,
          topic: updated.topic,
          difficulty: updated.difficulty,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({ question: updated });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      if (error instanceof Error && error.message === 'TYPE_MISMATCH') {
        next(
          new AppError(400, 'QUESTION_TYPE_IMMUTABLE', 'A question type cannot be changed after creation.'),
        );
        return;
      }
      next(
        new AppError(500, 'QUESTION_UPDATE_FAILED', 'Unable to update question.', { cause: error }),
      );
    }
  },
);

questionsRouter.delete(
  '/:questionId',
  requireOrgPermission('question:write'),
  async (req: OrgAuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['questionId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_QUESTION_ID', 'Question ID must be a valid UUID.');
      }

      const result = await deleteQuestionIfEligible(req.orgContext!.organizationId, parsedId.data);
      if (!result.deleted) {
        if (result.reason === 'NOT_FOUND') {
          throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found in this organization.');
        }
        throw new AppError(
          409,
          'QUESTION_IN_USE',
          'Cannot delete a question assigned to an existing assessment.',
        );
      }

      await writeAuditLog({
        organizationId: req.orgContext!.organizationId,
        actorUserId: req.dbUser!.id,
        action: 'question.deleted',
        resourceType: 'question',
        resourceId: parsedId.data,
        ipAddress: req.ip ?? null,
      });

      res.status(200).json({ deleted: true, questionId: parsedId.data });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'QUESTION_DELETE_FAILED', 'Unable to delete question.', { cause: error }),
      );
    }
  },
);
