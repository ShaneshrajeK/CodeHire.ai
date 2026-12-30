import { and, asc, count, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  assessmentQuestions,
  assessmentSnapshotSecrets,
  assessmentSnapshots,
  assessments,
  codingHiddenTestCases,
  codingQuestionDetails,
  mcqAnswerKeys,
  mcqOptions,
  questions,
  type AssessmentRecord,
} from './schema.ts';
import {
  buildImmutableSnapshotPair,
  toPublicAssignedQuestion,
  type SnapshotSourceItem,
} from '../server/modules/assessments/projections.ts';
import type {
  AssessmentDetailResponse,
  AssessmentRoundType,
  AssessmentStatus,
  AssessmentSummaryDto,
  AssignedQuestionPublicDto,
  AssignedQuestionRecruiterDto,
  CandidatePreviewResponse,
} from '../shared/types.ts';

function toSummaryDto(row: AssessmentRecord, questionCount: number): AssessmentSummaryDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    creatorUserId: row.creatorUserId,
    title: row.title,
    description: row.description,
    instructions: row.instructions,
    type: row.type as AssessmentRoundType,
    durationMinutes: row.durationMinutes,
    totalMarks: row.totalMarks,
    questionCount,
    startTime: row.startTime ? row.startTime.toISOString() : null,
    endTime: row.endTime ? row.endTime.toISOString() : null,
    status: row.status,
    publishedSnapshotId: row.publishedSnapshotId,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function loadLiveAssignedItems(
  assessmentId: string,
  includeConfidential: boolean,
): Promise<SnapshotSourceItem[]> {
  const links = await db
    .select({
      orderIndex: assessmentQuestions.orderIndex,
      marks: assessmentQuestions.marks,
      question: questions,
    })
    .from(assessmentQuestions)
    .innerJoin(questions, eq(assessmentQuestions.questionId, questions.id))
    .where(eq(assessmentQuestions.assessmentId, assessmentId))
    .orderBy(asc(assessmentQuestions.orderIndex));

  const items: SnapshotSourceItem[] = [];
  for (const link of links) {
    const q = link.question;
    const item: SnapshotSourceItem = {
      questionId: q.id,
      orderIndex: link.orderIndex,
      marks: link.marks,
      type: q.type as AssessmentRoundType,
      title: q.title,
      statement: q.statement,
      topic: q.topic,
      difficulty: q.difficulty,
    };

    if (q.type === 'AI_CODING') {
      const [details] = await db
        .select()
        .from(codingQuestionDetails)
        .where(eq(codingQuestionDetails.questionId, q.id))
        .limit(1);
      if (details) {
        item.codingDetails = {
          constraints: details.constraints,
          inputFormat: details.inputFormat,
          outputFormat: details.outputFormat,
          sampleInput: details.sampleInput,
          sampleOutput: details.sampleOutput,
          starterCode: details.starterCode,
          supportedLanguages: details.supportedLanguages,
        };
      }
      if (includeConfidential) {
        const tests = await db
          .select()
          .from(codingHiddenTestCases)
          .where(eq(codingHiddenTestCases.questionId, q.id))
          .orderBy(asc(codingHiddenTestCases.orderIndex));
        item.hiddenTestCases = tests.map((tc) => ({
          id: tc.id,
          orderIndex: tc.orderIndex,
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          weight: tc.weight,
          timeoutMs: tc.timeoutMs,
        }));
      }
    } else {
      const opts = await db
        .select()
        .from(mcqOptions)
        .where(eq(mcqOptions.questionId, q.id))
        .orderBy(asc(mcqOptions.optionIndex));
      item.mcqOptions = opts.map((o) => ({
        optionIndex: o.optionIndex,
        label: o.label,
        text: o.text,
      }));
      if (includeConfidential) {
        const [key] = await db
          .select()
          .from(mcqAnswerKeys)
          .where(eq(mcqAnswerKeys.questionId, q.id))
          .limit(1);
        if (key) {
          item.answerKey = {
            correctOptionIndex: key.correctOptionIndex,
            explanation: key.explanation,
          };
        }
      }
    }

    items.push(item);
  }

  return items;
}

export async function listAssessments(params: {
  organizationId: string;
  q?: string;
  type?: AssessmentRoundType;
  status?: AssessmentStatus;
  limit: number;
  offset: number;
}): Promise<AssessmentSummaryDto[]> {
  try {
    const filters = [eq(assessments.organizationId, params.organizationId)];
    if (params.type) filters.push(eq(assessments.type, params.type));
    if (params.status) filters.push(eq(assessments.status, params.status));
    if (params.q && params.q.length > 0) {
      const pattern = `%${params.q}%`;
      filters.push(
        or(ilike(assessments.title, pattern), ilike(assessments.description, pattern))!,
      );
    }

    const rows = await db
      .select()
      .from(assessments)
      .where(and(...filters))
      .orderBy(desc(assessments.updatedAt))
      .limit(params.limit)
      .offset(params.offset);

    if (rows.length === 0) return [];

    const countRows = await db
      .select({
        assessmentId: assessmentQuestions.assessmentId,
        questionCount: count(),
      })
      .from(assessmentQuestions)
      .groupBy(assessmentQuestions.assessmentId);

    const countMap = new Map<string, number>();
    for (const r of countRows) {
      countMap.set(r.assessmentId, Number(r.questionCount));
    }

    return rows.map((row) => toSummaryDto(row, countMap.get(row.id) ?? 0));
  } catch (error) {
    console.error('Database list assessments failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createAssessment(params: {
  organizationId: string;
  creatorUserId: string;
  title: string;
  description: string;
  instructions: string;
  type: AssessmentRoundType;
  durationMinutes: number;
  startTime?: string | null;
  endTime?: string | null;
}): Promise<AssessmentSummaryDto> {
  try {
    const [row] = await db
      .insert(assessments)
      .values({
        organizationId: params.organizationId,
        creatorUserId: params.creatorUserId,
        title: params.title,
        description: params.description,
        instructions: params.instructions,
        type: params.type,
        durationMinutes: params.durationMinutes,
        totalMarks: 0,
        startTime: params.startTime ? new Date(params.startTime) : null,
        endTime: params.endTime ? new Date(params.endTime) : null,
        status: 'DRAFT',
      })
      .returning();

    return toSummaryDto(row, 0);
  } catch (error) {
    console.error('Database create assessment failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateDraftAssessment(
  organizationId: string,
  assessmentId: string,
  updates: {
    title?: string;
    description?: string;
    instructions?: string;
    durationMinutes?: number;
    startTime?: string | null;
    endTime?: string | null;
  },
): Promise<{ status: 'OK'; assessment: AssessmentSummaryDto } | { status: 'NOT_FOUND' | 'NOT_DRAFT' }> {
  try {
    const [existing] = await db
      .select()
      .from(assessments)
      .where(and(eq(assessments.id, assessmentId), eq(assessments.organizationId, organizationId)))
      .limit(1);

    if (!existing) return { status: 'NOT_FOUND' };
    if (existing.status !== 'DRAFT') return { status: 'NOT_DRAFT' };

    const patch: Partial<typeof assessments.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (updates.title !== undefined) patch.title = updates.title;
    if (updates.description !== undefined) patch.description = updates.description;
    if (updates.instructions !== undefined) patch.instructions = updates.instructions;
    if (updates.durationMinutes !== undefined) patch.durationMinutes = updates.durationMinutes;
    if (updates.startTime !== undefined) {
      patch.startTime = updates.startTime ? new Date(updates.startTime) : null;
    }
    if (updates.endTime !== undefined) {
      patch.endTime = updates.endTime ? new Date(updates.endTime) : null;
    }

    const [updated] = await db
      .update(assessments)
      .set(patch)
      .where(eq(assessments.id, existing.id))
      .returning();

    const [countRow] = await db
      .select({ value: count() })
      .from(assessmentQuestions)
      .where(eq(assessmentQuestions.assessmentId, existing.id));

    return { status: 'OK', assessment: toSummaryDto(updated, Number(countRow?.value ?? 0)) };
  } catch (error) {
    console.error('Database update draft assessment failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function assignQuestionsToDraft(params: {
  organizationId: string;
  assessmentId: string;
  items: Array<{ questionId: string; marks: number }>;
}): Promise<
  | { status: 'OK'; totalMarks: number; questionCount: number }
  | { status: 'NOT_FOUND' | 'NOT_DRAFT' | 'INVALID_QUESTION' | 'TYPE_MISMATCH' }
> {
  try {
    return await db.transaction(async (tx) => {
      const [assessment] = await tx
        .select()
        .from(assessments)
        .where(
          and(
            eq(assessments.id, params.assessmentId),
            eq(assessments.organizationId, params.organizationId),
          ),
        )
        .limit(1);

      if (!assessment) return { status: 'NOT_FOUND' as const };
      if (assessment.status !== 'DRAFT') return { status: 'NOT_DRAFT' as const };

      if (params.items.length > 0) {
        const questionIds = params.items.map((item) => item.questionId);
        const foundQuestions = await tx
          .select({ id: questions.id, type: questions.type })
          .from(questions)
          .where(
            and(
              eq(questions.organizationId, params.organizationId),
              inArray(questions.id, questionIds),
            ),
          );

        if (foundQuestions.length !== questionIds.length) {
          return { status: 'INVALID_QUESTION' as const };
        }

        if (foundQuestions.some((q) => q.type !== assessment.type)) {
          return { status: 'TYPE_MISMATCH' as const };
        }
      }

      await tx
        .delete(assessmentQuestions)
        .where(eq(assessmentQuestions.assessmentId, assessment.id));

      let totalMarks = 0;
      if (params.items.length > 0) {
        await tx.insert(assessmentQuestions).values(
          params.items.map((item, idx) => {
            totalMarks += item.marks;
            return {
              assessmentId: assessment.id,
              questionId: item.questionId,
              orderIndex: idx,
              marks: item.marks,
            };
          }),
        );
      }

      await tx
        .update(assessments)
        .set({ totalMarks, updatedAt: new Date() })
        .where(eq(assessments.id, assessment.id));

      return {
        status: 'OK' as const,
        totalMarks,
        questionCount: params.items.length,
      };
    });
  } catch (error) {
    console.error('Database assign assessment questions failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getAssessmentDetailInOrg(
  organizationId: string,
  assessmentId: string,
  includeConfidential: boolean,
): Promise<AssessmentDetailResponse | null> {
  try {
    const [row] = await db
      .select()
      .from(assessments)
      .where(and(eq(assessments.id, assessmentId), eq(assessments.organizationId, organizationId)))
      .limit(1);

    if (!row) return null;

    // Published and archived assessments serve their IMMUTABLE snapshot
    if (row.publishedSnapshotId) {
      const [snapshot] = await db
        .select()
        .from(assessmentSnapshots)
        .where(eq(assessmentSnapshots.id, row.publishedSnapshotId))
        .limit(1);

      if (snapshot) {
        const publicList = snapshot.questionsPayload as unknown as AssignedQuestionPublicDto[];
        type SnapshotSecretsPayload = {
          mcqAnswerKeys?: Record<string, { correctOptionIndex: number; explanation: string }>;
          codingHiddenTestCases?: Record<string, unknown[]>;
        };
        let secretData: SnapshotSecretsPayload | null = null;

        if (includeConfidential) {
          const [secretRow] = await db
            .select()
            .from(assessmentSnapshotSecrets)
            .where(eq(assessmentSnapshotSecrets.snapshotId, snapshot.id))
            .limit(1);
          if (secretRow) {
            secretData = secretRow.secretsPayload as unknown as SnapshotSecretsPayload;
          }
        }

        const mapped: AssignedQuestionRecruiterDto[] = publicList.map((q) => {
          const entry: AssignedQuestionRecruiterDto = { ...toPublicAssignedQuestion(q) };
          if (includeConfidential && secretData) {
            if (q.type === 'MCQ' && secretData.mcqAnswerKeys?.[q.questionId]) {
              entry.answerKey = secretData.mcqAnswerKeys[q.questionId];
              entry.hasAnswerKey = true;
            }
            if (q.type === 'AI_CODING' && secretData.codingHiddenTestCases?.[q.questionId]) {
              const tests = secretData.codingHiddenTestCases[q.questionId] as NonNullable<
                AssignedQuestionRecruiterDto['hiddenTestCases']
              >;
              entry.hiddenTestCases = tests;
              entry.hiddenTestCaseCount = tests.length;
            }
          }
          return entry;
        });

        return {
          assessment: {
            ...toSummaryDto(row, mapped.length),
            title: snapshot.title,
            description: snapshot.description,
            instructions: snapshot.instructions,
            durationMinutes: snapshot.durationMinutes,
            totalMarks: snapshot.totalMarks,
            startTime: snapshot.startTime ? snapshot.startTime.toISOString() : null,
            endTime: snapshot.endTime ? snapshot.endTime.toISOString() : null,
          },
          source: 'published-snapshot',
          snapshotVersion: snapshot.version,
          questions: mapped,
        };
      }
    }

    const liveItems = await loadLiveAssignedItems(row.id, includeConfidential);
    const mapped: AssignedQuestionRecruiterDto[] = liveItems.map((item) => {
      const entry: AssignedQuestionRecruiterDto = {
        ...toPublicAssignedQuestion(item),
      };
      if (includeConfidential) {
        if (item.type === 'MCQ' && item.answerKey) {
          entry.answerKey = item.answerKey;
          entry.hasAnswerKey = true;
        }
        if (item.type === 'AI_CODING') {
          entry.hiddenTestCases = item.hiddenTestCases ?? [];
          entry.hiddenTestCaseCount = entry.hiddenTestCases.length;
        }
      }
      return entry;
    });

    return {
      assessment: toSummaryDto(row, mapped.length),
      source: 'draft-live',
      questions: mapped,
    };
  } catch (error) {
    console.error('Database get assessment detail failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getCandidatePreviewInOrg(
  organizationId: string,
  assessmentId: string,
): Promise<CandidatePreviewResponse | null> {
  // Always pass includeConfidential=false AND double-strip through toPublicAssignedQuestion
  const detail = await getAssessmentDetailInOrg(organizationId, assessmentId, false);
  if (!detail) return null;

  return {
    assessment: {
      id: detail.assessment.id,
      title: detail.assessment.title,
      description: detail.assessment.description,
      instructions: detail.assessment.instructions,
      type: detail.assessment.type,
      durationMinutes: detail.assessment.durationMinutes,
      totalMarks: detail.assessment.totalMarks,
      startTime: detail.assessment.startTime,
      endTime: detail.assessment.endTime,
      status: detail.assessment.status,
    },
    source: detail.source,
    questions: detail.questions.map((q) => toPublicAssignedQuestion(q)),
  };
}

export async function publishAssessmentInOrg(params: {
  organizationId: string;
  assessmentId: string;
  publisherUserId: string;
}): Promise<
  | { status: 'OK'; assessment: AssessmentSummaryDto; snapshotId: string; version: number }
  | { status: 'NOT_FOUND' | 'NOT_DRAFT' | 'EMPTY_QUESTIONS' | 'INCOMPLETE_SECRETS'; message?: string }
> {
  try {
    const [existing] = await db
      .select()
      .from(assessments)
      .where(
        and(
          eq(assessments.id, params.assessmentId),
          eq(assessments.organizationId, params.organizationId),
        ),
      )
      .limit(1);

    if (!existing) return { status: 'NOT_FOUND' };
    if (existing.status !== 'DRAFT') return { status: 'NOT_DRAFT' };

    const items = await loadLiveAssignedItems(existing.id, true);
    if (items.length === 0) {
      return { status: 'EMPTY_QUESTIONS', message: 'Assign at least one question before publishing.' };
    }

    for (const item of items) {
      if (item.type === 'MCQ') {
        if (!item.mcqOptions || item.mcqOptions.length !== 4 || !item.answerKey) {
          return {
            status: 'INCOMPLETE_SECRETS',
            message: `MCQ "${item.title}" requires exactly 4 options and 1 correct answer key.`,
          };
        }
      } else if (!item.hiddenTestCases || item.hiddenTestCases.length === 0) {
        return {
          status: 'INCOMPLETE_SECRETS',
          message: `Coding question "${item.title}" requires at least 1 hidden test case.`,
        };
      }
    }

    const built = buildImmutableSnapshotPair(items);
    const now = new Date();

    const result = await db.transaction(async (tx) => {
      const [verRow] = await tx
        .select({ countValue: count() })
        .from(assessmentSnapshots)
        .where(eq(assessmentSnapshots.assessmentId, existing.id));
      const version = Number(verRow?.countValue ?? 0) + 1;

      const [snapshot] = await tx
        .insert(assessmentSnapshots)
        .values({
          assessmentId: existing.id,
          organizationId: existing.organizationId,
          version,
          title: existing.title,
          description: existing.description,
          instructions: existing.instructions,
          type: existing.type,
          durationMinutes: existing.durationMinutes,
          totalMarks: built.totalMarks,
          startTime: existing.startTime,
          endTime: existing.endTime,
          questionsPayload: built.publicQuestions as unknown as Record<string, unknown>[],
          publishedByUserId: params.publisherUserId,
          publishedAt: now,
        })
        .returning();

      await tx.insert(assessmentSnapshotSecrets).values({
        snapshotId: snapshot.id,
        organizationId: existing.organizationId,
        secretsPayload: built.secretsPayload as unknown as Record<string, unknown>,
      });

      const [updated] = await tx
        .update(assessments)
        .set({
          status: 'PUBLISHED',
          totalMarks: built.totalMarks,
          publishedSnapshotId: snapshot.id,
          publishedAt: now,
          updatedAt: now,
        })
        .where(eq(assessments.id, existing.id))
        .returning();

      return {
        assessment: toSummaryDto(updated, built.publicQuestions.length),
        snapshotId: snapshot.id,
        version,
      };
    });

    return { status: 'OK', ...result };
  } catch (error) {
    console.error('Database publish assessment failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function archiveAssessmentInOrg(
  organizationId: string,
  assessmentId: string,
): Promise<{ status: 'OK'; assessment: AssessmentSummaryDto } | { status: 'NOT_FOUND' | 'ALREADY_ARCHIVED' }> {
  try {
    const [existing] = await db
      .select()
      .from(assessments)
      .where(and(eq(assessments.id, assessmentId), eq(assessments.organizationId, organizationId)))
      .limit(1);

    if (!existing) return { status: 'NOT_FOUND' };
    if (existing.status === 'ARCHIVED') return { status: 'ALREADY_ARCHIVED' };

    const now = new Date();
    const [updated] = await db
      .update(assessments)
      .set({ status: 'ARCHIVED', archivedAt: now, updatedAt: now })
      .where(eq(assessments.id, existing.id))
      .returning();

    const [countRow] = await db
      .select({ value: count() })
      .from(assessmentQuestions)
      .where(eq(assessmentQuestions.assessmentId, existing.id));

    return { status: 'OK', assessment: toSummaryDto(updated, Number(countRow?.value ?? 0)) };
  } catch (error) {
    console.error('Database archive assessment failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
