import { Router } from 'express';
import { writeAuditLog } from '../../db/audit.ts';
import {
  getCandidateAttemptDetail,
  getCandidateDashboard,
  startCandidateAttempt,
  submitCandidateAttempt,
} from '../../db/attempts.ts';
import { acceptCandidateInvitationByToken } from '../../db/candidateInvitations.ts';
import {
  createCodingSubmission,
  getCandidateWorkspace,
  upsertCodingDraft,
  upsertMcqAnswer,
} from '../../db/submissions.ts';
import { getCandidateAttemptEvaluation } from '../../db/evaluations.ts';
import { getCandidateFullReport } from '../../db/reports.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  acceptCandidateInvitationSchema,
  createCodingSubmissionSchema,
  saveCodingDraftSchema,
  saveMcqAnswerSchema,
  uuidParamSchema,
} from '../../shared/schemas.ts';
import { AppError } from '../lib/errors.ts';

export const candidateRouter = Router();

// All candidate endpoints require verified Firebase authentication
candidateRouter.use(requireAuth);

/**
 * POST /api/candidate/invitations/accept
 * Accepts a cryptographically random, email-bound, single-use candidate invitation.
 */
candidateRouter.post('/invitations/accept', async (req: AuthRequest, res, next) => {
  try {
    const parsed = acceptCandidateInvitationSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid invitation token.',
      );
    }

    const result = await acceptCandidateInvitationByToken({
      rawToken: parsed.data.token,
      userId: req.dbUser!.id,
      userEmail: req.dbUser!.email,
    });

    if (!result.ok) {
      throw new AppError(result.statusCode, result.code, result.message);
    }

    await writeAuditLog({
      organizationId: result.organizationId,
      actorUserId: req.dbUser!.id,
      action: 'candidate_invitation.accepted',
      resourceType: 'assessment_attempt',
      resourceId: result.attemptId,
      metadata: {
        invitationId: result.invitationId,
        assessmentId: result.assessmentId,
        membershipCreated: result.membershipCreated,
      },
      ipAddress: req.ip ?? null,
    });

    res.status(200).json({
      accepted: true,
      organizationId: result.organizationId,
      assessmentId: result.assessmentId,
      attemptId: result.attemptId,
      membershipCreated: result.membershipCreated,
    });
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(
      new AppError(500, 'CANDIDATE_INVITE_ACCEPT_FAILED', 'Unable to accept candidate invitation.', {
        cause: error,
      }),
    );
  }
});

/**
 * GET /api/candidate/dashboard
 * Returns ONLY the authenticated candidate's own assigned assessments and attempts.
 */
candidateRouter.get('/dashboard', async (req: AuthRequest, res, next) => {
  try {
    const dashboard = await getCandidateDashboard(req.dbUser!.id);
    res.status(200).json(dashboard);
  } catch (error) {
    next(
      new AppError(500, 'CANDIDATE_DASHBOARD_FAILED', 'Unable to load your assigned assessments.', {
        cause: error,
      }),
    );
  }
});

/**
 * GET /api/candidate/attempts/:attemptId
 * Returns candidate-owned attempt status, server timer state, and candidate-safe questions.
 * Strictly excludes MCQ answers and hidden coding test cases.
 */
candidateRouter.get('/attempts/:attemptId', async (req: AuthRequest, res, next) => {
  try {
    const parsedId = uuidParamSchema.safeParse(req.params['attemptId']);
    if (!parsedId.success) {
      throw new AppError(400, 'INVALID_ATTEMPT_ID', 'Attempt ID must be a valid UUID.');
    }

    const detail = await getCandidateAttemptDetail(req.dbUser!.id, parsedId.data);
    if (!detail) {
      throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Assessment attempt not found.');
    }

    res.status(200).json(detail);
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(
      new AppError(500, 'ATTEMPT_READ_FAILED', 'Unable to load assessment attempt.', {
        cause: error,
      }),
    );
  }
});

/**
 * POST /api/candidate/attempts/:attemptId/start
 * Starts an assigned attempt strictly using the server clock and schedule window.
 */
candidateRouter.post('/attempts/:attemptId/start', async (req: AuthRequest, res, next) => {
  try {
    const parsedId = uuidParamSchema.safeParse(req.params['attemptId']);
    if (!parsedId.success) {
      throw new AppError(400, 'INVALID_ATTEMPT_ID', 'Attempt ID must be a valid UUID.');
    }

    const outcome = await startCandidateAttempt(req.dbUser!.id, parsedId.data);
    if (outcome.status !== 'OK') {
      if (outcome.status === 'NOT_FOUND') {
        throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Assessment attempt not found.');
      }
      throw new AppError(409, outcome.status, outcome.message);
    }

    await writeAuditLog({
      organizationId: outcome.organizationId,
      actorUserId: req.dbUser!.id,
      action: 'attempt.started',
      resourceType: 'assessment_attempt',
      resourceId: outcome.attemptId,
      metadata: {
        assessmentId: outcome.assessmentId,
        startedAt: outcome.startedAt,
        expiresAt: outcome.expiresAt,
      },
      ipAddress: req.ip ?? null,
    });

    res.status(200).json({
      attemptId: outcome.attemptId,
      status: 'IN_PROGRESS',
      startedAt: outcome.startedAt,
      expiresAt: outcome.expiresAt,
      serverTime: outcome.serverTime,
    });
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(
      new AppError(500, 'ATTEMPT_START_FAILED', 'Unable to start assessment attempt.', {
        cause: error,
      }),
    );
  }
});

/**
 * POST /api/candidate/attempts/:attemptId/submit
 * Finalizes an active attempt strictly before the server-enforced expiry timestamp.
 */
candidateRouter.post('/attempts/:attemptId/submit', async (req: AuthRequest, res, next) => {
  try {
    const parsedId = uuidParamSchema.safeParse(req.params['attemptId']);
    if (!parsedId.success) {
      throw new AppError(400, 'INVALID_ATTEMPT_ID', 'Attempt ID must be a valid UUID.');
    }

    const outcome = await submitCandidateAttempt(req.dbUser!.id, parsedId.data);
    if (outcome.status !== 'OK') {
      if (outcome.status === 'NOT_FOUND') {
        throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Assessment attempt not found.');
      }
      throw new AppError(409, outcome.status, outcome.message);
    }

    await writeAuditLog({
      organizationId: outcome.organizationId,
      actorUserId: req.dbUser!.id,
      action: 'attempt.submitted',
      resourceType: 'assessment_attempt',
      resourceId: outcome.attemptId,
      metadata: {
        assessmentId: outcome.assessmentId,
        submittedAt: outcome.submittedAt,
      },
      ipAddress: req.ip ?? null,
    });

    res.status(200).json({
      attemptId: outcome.attemptId,
      status: 'SUBMITTED',
      submittedAt: outcome.submittedAt,
      serverTime: outcome.serverTime,
    });
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(
      new AppError(500, 'ATTEMPT_SUBMIT_FAILED', 'Unable to submit assessment attempt.', {
        cause: error,
      }),
    );
  }
});

// =============================================================================
// MODULE 5 — CANDIDATE CODING & MCQ WORKSPACE PERSISTENCE
// =============================================================================

/**
 * GET /api/candidate/attempts/:attemptId/workspace
 * Loads candidate-safe snapshot questions alongside saved drafts, versioned
 * coding submissions (AWAITING_EVALUATION), and MCQ answers.
 */
candidateRouter.get('/attempts/:attemptId/workspace', async (req: AuthRequest, res, next) => {
  try {
    const parsedId = uuidParamSchema.safeParse(req.params['attemptId']);
    if (!parsedId.success) {
      throw new AppError(400, 'INVALID_ATTEMPT_ID', 'Attempt ID must be a valid UUID.');
    }

    const workspace = await getCandidateWorkspace(req.dbUser!.id, parsedId.data);
    if (!workspace) {
      throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Assessment attempt not found.');
    }

    res.status(200).json(workspace);
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(
      new AppError(500, 'WORKSPACE_LOAD_FAILED', 'Unable to load assessment workspace.', {
        cause: error,
      }),
    );
  }
});

/**
 * PUT /api/candidate/attempts/:attemptId/coding/draft
 * Autosaves a candidate's working code draft for an active coding attempt.
 */
candidateRouter.put('/attempts/:attemptId/coding/draft', async (req: AuthRequest, res, next) => {
  try {
    const parsedId = uuidParamSchema.safeParse(req.params['attemptId']);
    if (!parsedId.success) {
      throw new AppError(400, 'INVALID_ATTEMPT_ID', 'Attempt ID must be a valid UUID.');
    }

    const parsed = saveCodingDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid coding draft payload.',
      );
    }

    const outcome = await upsertCodingDraft({
      candidateUserId: req.dbUser!.id,
      attemptId: parsedId.data,
      questionId: parsed.data.questionId,
      language: parsed.data.language,
      code: parsed.data.code,
    });

    if (outcome.status !== 'OK') {
      if (outcome.status === 'NOT_FOUND') {
        throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Assessment attempt not found.');
      }
      if (outcome.status === 'INVALID_QUESTION' || outcome.status === 'LANGUAGE_NOT_ALLOWED') {
        throw new AppError(400, outcome.status, outcome.message);
      }
      throw new AppError(409, outcome.status, outcome.message);
    }

    res.status(200).json({ draft: outcome.draft, serverTime: outcome.serverTime });
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(
      new AppError(500, 'DRAFT_SAVE_FAILED', 'Unable to save coding draft.', {
        cause: error,
      }),
    );
  }
});

/**
 * POST /api/candidate/attempts/:attemptId/coding/submissions
 * Saves an immutable, versioned coding submission labeled AWAITING_EVALUATION.
 */
candidateRouter.post(
  '/attempts/:attemptId/coding/submissions',
  async (req: AuthRequest, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params['attemptId']);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ATTEMPT_ID', 'Attempt ID must be a valid UUID.');
      }

      const parsed = createCodingSubmissionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid coding submission payload.',
        );
      }

      const outcome = await createCodingSubmission({
        candidateUserId: req.dbUser!.id,
        attemptId: parsedId.data,
        questionId: parsed.data.questionId,
        language: parsed.data.language,
        code: parsed.data.code,
      });

      if (outcome.status !== 'OK') {
        if (outcome.status === 'NOT_FOUND') {
          throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Assessment attempt not found.');
        }
        if (outcome.status === 'INVALID_QUESTION' || outcome.status === 'LANGUAGE_NOT_ALLOWED') {
          throw new AppError(400, outcome.status, outcome.message);
        }
        throw new AppError(409, outcome.status, outcome.message);
      }

      res.status(201).json({
        submission: outcome.submission,
        draft: outcome.draft,
        serverTime: outcome.serverTime,
      });
    } catch (error) {
      if (error instanceof AppError) {
        next(error);
        return;
      }
      next(
        new AppError(500, 'CODING_SUBMISSION_FAILED', 'Unable to save coding submission.', {
          cause: error,
        }),
      );
    }
  },
);

/**
 * PUT /api/candidate/attempts/:attemptId/mcq/answer
 * Saves an MCQ selection and mark-for-review flag without exposing any answer keys.
 */
candidateRouter.put('/attempts/:attemptId/mcq/answer', async (req: AuthRequest, res, next) => {
  try {
    const parsedId = uuidParamSchema.safeParse(req.params['attemptId']);
    if (!parsedId.success) {
      throw new AppError(400, 'INVALID_ATTEMPT_ID', 'Attempt ID must be a valid UUID.');
    }

    const parsed = saveMcqAnswerSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid MCQ answer payload.',
      );
    }

    const outcome = await upsertMcqAnswer({
      candidateUserId: req.dbUser!.id,
      attemptId: parsedId.data,
      questionId: parsed.data.questionId,
      selectedOptionIndex: parsed.data.selectedOptionIndex,
      markedForReview: parsed.data.markedForReview,
    });

    if (outcome.status !== 'OK') {
      if (outcome.status === 'NOT_FOUND') {
        throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Assessment attempt not found.');
      }
      if (outcome.status === 'INVALID_QUESTION') {
        throw new AppError(400, outcome.status, outcome.message);
      }
      throw new AppError(409, outcome.status, outcome.message);
    }

    res.status(200).json({ answer: outcome.answer, serverTime: outcome.serverTime });
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(
      new AppError(500, 'MCQ_ANSWER_SAVE_FAILED', 'Unable to save MCQ answer.', {
        cause: error,
      }),
    );
  }
});

// =============================================================================
// MODULE 6 — CANDIDATE-SAFE EVALUATION SUMMARY READ
// =============================================================================

/**
 * GET /api/candidate/attempts/:attemptId/evaluation
 * Returns only the candidate's own evaluation summary with all MCQ answer keys,
 * explanations, and hidden coding test details strictly stripped.
 */
candidateRouter.get('/attempts/:attemptId/evaluation', async (req: AuthRequest, res, next) => {
  try {
    const parsedId = uuidParamSchema.safeParse(req.params['attemptId']);
    if (!parsedId.success) {
      throw new AppError(400, 'INVALID_ATTEMPT_ID', 'Attempt ID must be a valid UUID.');
    }

    const result = await getCandidateAttemptEvaluation(req.dbUser!.id, parsedId.data);
    if (result.status !== 'OK') {
      if (result.status === 'NOT_FOUND') {
        throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Assessment attempt not found.');
      }
      res.status(200).json({ evaluation: null, status: 'AWAITING_EVALUATION' });
      return;
    }

    res.status(200).json({ evaluation: result.evaluation, status: result.evaluation.authority });
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(
      new AppError(500, 'CANDIDATE_EVALUATION_FAILED', 'Unable to load evaluation summary.', {
        cause: error,
      }),
    );
  }
});

/**
 * GET /api/candidate/attempts/:attemptId/report
 * Returns the candidate's own report combining deterministic scores, safe code quality
 * observations, estimated complexity, and candidate-facing AI feedback ONLY.
 * Strictly strips MCQ answer keys, hidden test cases, and recruiter-only reports.
 */
candidateRouter.get('/attempts/:attemptId/report', async (req: AuthRequest, res, next) => {
  try {
    const parsedId = uuidParamSchema.safeParse(req.params['attemptId']);
    if (!parsedId.success) {
      throw new AppError(400, 'INVALID_ATTEMPT_ID', 'Attempt ID must be a valid UUID.');
    }

    const result = await getCandidateFullReport(req.dbUser!.id, parsedId.data);
    if (result.status !== 'OK') {
      throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Assessment attempt not found.');
    }

    res.status(200).json(result.report);
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(
      new AppError(500, 'CANDIDATE_REPORT_FAILED', 'Unable to load candidate report.', {
        cause: error,
      }),
    );
  }
});
