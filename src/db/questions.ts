import { and, asc, count, desc, eq, ilike, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  assessmentQuestions,
  codingHiddenTestCases,
  codingQuestionDetails,
  mcqAnswerKeys,
  mcqOptions,
  questions,
} from './schema.ts';
import {
  MCQ_OPTION_LABELS,
  type AssessmentRoundType,
  type QuestionDetailRecruiterDto,
  type QuestionDifficulty,
  type QuestionSummaryDto,
} from '../shared/types.ts';

export interface CreateCodingQuestionInput {
  organizationId: string;
  creatorUserId: string;
  type: AssessmentRoundType.AI_CODING;
  title: string;
  statement: string;
  topic: string;
  difficulty: QuestionDifficulty;
  defaultMarks: number;
  constraints: string;
  inputFormat: string;
  outputFormat: string;
  sampleInput: string;
  sampleOutput: string;
  supportedLanguages: string[];
  starterCode: Record<string, string>;
  hiddenTestCases: Array<{
    input: string;
    expectedOutput: string;
    weight: number;
    timeoutMs: number;
  }>;
}

export interface CreateMcqQuestionInput {
  organizationId: string;
  creatorUserId: string;
  type: AssessmentRoundType.MCQ;
  title: string;
  statement: string;
  topic: string;
  difficulty: QuestionDifficulty;
  defaultMarks: number;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
}

export type CreateQuestionInput = CreateCodingQuestionInput | CreateMcqQuestionInput;

export async function listQuestionTopics(organizationId: string): Promise<string[]> {
  try {
    const rows = await db
      .selectDistinct({ topic: questions.topic })
      .from(questions)
      .where(eq(questions.organizationId, organizationId))
      .orderBy(asc(questions.topic));
    return rows.map((r) => r.topic);
  } catch (error) {
    console.error('Database list question topics failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listQuestions(params: {
  organizationId: string;
  q?: string;
  type?: AssessmentRoundType;
  topic?: string;
  difficulty?: QuestionDifficulty;
  limit: number;
  offset: number;
}): Promise<QuestionSummaryDto[]> {
  try {
    const filters = [eq(questions.organizationId, params.organizationId)];
    if (params.type) filters.push(eq(questions.type, params.type));
    if (params.difficulty) filters.push(eq(questions.difficulty, params.difficulty));
    if (params.topic) filters.push(eq(questions.topic, params.topic));
    if (params.q && params.q.length > 0) {
      const pattern = `%${params.q}%`;
      filters.push(
        or(
          ilike(questions.title, pattern),
          ilike(questions.statement, pattern),
          ilike(questions.topic, pattern),
        )!,
      );
    }

    const rows = await db
      .select()
      .from(questions)
      .where(and(...filters))
      .orderBy(desc(questions.updatedAt))
      .limit(params.limit)
      .offset(params.offset);

    if (rows.length === 0) return [];

    const usageRows = await db
      .select({
        questionId: assessmentQuestions.questionId,
        usageCount: count(),
      })
      .from(assessmentQuestions)
      .groupBy(assessmentQuestions.questionId);

    const usageMap = new Map<string, number>();
    for (const u of usageRows) {
      usageMap.set(u.questionId, Number(u.usageCount));
    }

    return rows.map((row) => {
      const usageCount = usageMap.get(row.id) ?? 0;
      return {
        id: row.id,
        organizationId: row.organizationId,
        type: row.type as AssessmentRoundType,
        title: row.title,
        statement: row.statement,
        topic: row.topic,
        difficulty: row.difficulty,
        defaultMarks: row.defaultMarks,
        usageCount,
        canDelete: usageCount === 0,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  } catch (error) {
    console.error('Database list questions failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getQuestionDetailInOrg(
  organizationId: string,
  questionId: string,
  includeConfidential: boolean,
): Promise<QuestionDetailRecruiterDto | null> {
  try {
    const [base] = await db
      .select()
      .from(questions)
      .where(and(eq(questions.id, questionId), eq(questions.organizationId, organizationId)))
      .limit(1);

    if (!base) return null;

    const [usageRow] = await db
      .select({ usageCount: count() })
      .from(assessmentQuestions)
      .where(eq(assessmentQuestions.questionId, base.id));
    const usageCount = Number(usageRow?.usageCount ?? 0);

    const dto: QuestionDetailRecruiterDto = {
      id: base.id,
      organizationId: base.organizationId,
      type: base.type as AssessmentRoundType,
      title: base.title,
      statement: base.statement,
      topic: base.topic,
      difficulty: base.difficulty,
      defaultMarks: base.defaultMarks,
      usageCount,
      canDelete: usageCount === 0,
      createdAt: base.createdAt.toISOString(),
      updatedAt: base.updatedAt.toISOString(),
    };

    if (base.type === 'AI_CODING') {
      const [details] = await db
        .select()
        .from(codingQuestionDetails)
        .where(eq(codingQuestionDetails.questionId, base.id))
        .limit(1);

      if (details) {
        dto.codingDetails = {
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
          .where(eq(codingHiddenTestCases.questionId, base.id))
          .orderBy(asc(codingHiddenTestCases.orderIndex));

        dto.hiddenTestCases = tests.map((tc) => ({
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
        .where(eq(mcqOptions.questionId, base.id))
        .orderBy(asc(mcqOptions.optionIndex));

      dto.mcqOptions = opts.map((opt) => ({
        optionIndex: opt.optionIndex,
        label: opt.label,
        text: opt.text,
      }));

      if (includeConfidential) {
        const [key] = await db
          .select()
          .from(mcqAnswerKeys)
          .where(eq(mcqAnswerKeys.questionId, base.id))
          .limit(1);
        if (key) {
          dto.answerKey = {
            correctOptionIndex: key.correctOptionIndex,
            explanation: key.explanation,
          };
        }
      }
    }

    return dto;
  } catch (error) {
    console.error('Database get question detail failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createQuestion(
  input: CreateQuestionInput,
): Promise<QuestionDetailRecruiterDto> {
  try {
    const createdId = await db.transaction(async (tx) => {
      const [base] = await tx
        .insert(questions)
        .values({
          organizationId: input.organizationId,
          creatorUserId: input.creatorUserId,
          type: input.type,
          title: input.title,
          statement: input.statement,
          topic: input.topic,
          difficulty: input.difficulty,
          defaultMarks: input.defaultMarks,
        })
        .returning();

      if (input.type === 'AI_CODING') {
        await tx.insert(codingQuestionDetails).values({
          questionId: base.id,
          constraints: input.constraints,
          inputFormat: input.inputFormat,
          outputFormat: input.outputFormat,
          sampleInput: input.sampleInput,
          sampleOutput: input.sampleOutput,
          starterCode: input.starterCode,
          supportedLanguages: input.supportedLanguages,
        });

        if (input.hiddenTestCases.length > 0) {
          await tx.insert(codingHiddenTestCases).values(
            input.hiddenTestCases.map((tc, index) => ({
              questionId: base.id,
              orderIndex: index,
              input: tc.input,
              expectedOutput: tc.expectedOutput,
              weight: tc.weight,
              timeoutMs: tc.timeoutMs,
            })),
          );
        }
      } else {
        await tx.insert(mcqOptions).values(
          input.options.map((text, index) => ({
            questionId: base.id,
            optionIndex: index,
            label: MCQ_OPTION_LABELS[index],
            text,
          })),
        );

        await tx.insert(mcqAnswerKeys).values({
          questionId: base.id,
          correctOptionIndex: input.correctOptionIndex,
          explanation: input.explanation,
        });
      }

      return base.id;
    });

    const detail = await getQuestionDetailInOrg(input.organizationId, createdId, true);
    if (!detail) {
      throw new Error('Created question could not be reloaded.');
    }
    return detail;
  } catch (error) {
    console.error('Database create question failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateQuestionInOrg(
  organizationId: string,
  questionId: string,
  input: CreateQuestionInput,
): Promise<QuestionDetailRecruiterDto | null> {
  try {
    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(questions)
        .where(and(eq(questions.id, questionId), eq(questions.organizationId, organizationId)))
        .limit(1);

      if (!existing) return null;
      if (existing.type !== input.type) {
        throw new Error('TYPE_MISMATCH');
      }

      await tx
        .update(questions)
        .set({
          title: input.title,
          statement: input.statement,
          topic: input.topic,
          difficulty: input.difficulty,
          defaultMarks: input.defaultMarks,
          updatedAt: new Date(),
        })
        .where(eq(questions.id, existing.id));

      if (input.type === 'AI_CODING') {
        await tx
          .insert(codingQuestionDetails)
          .values({
            questionId: existing.id,
            constraints: input.constraints,
            inputFormat: input.inputFormat,
            outputFormat: input.outputFormat,
            sampleInput: input.sampleInput,
            sampleOutput: input.sampleOutput,
            starterCode: input.starterCode,
            supportedLanguages: input.supportedLanguages,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: codingQuestionDetails.questionId,
            set: {
              constraints: input.constraints,
              inputFormat: input.inputFormat,
              outputFormat: input.outputFormat,
              sampleInput: input.sampleInput,
              sampleOutput: input.sampleOutput,
              starterCode: input.starterCode,
              supportedLanguages: input.supportedLanguages,
              updatedAt: new Date(),
            },
          });

        await tx
          .delete(codingHiddenTestCases)
          .where(eq(codingHiddenTestCases.questionId, existing.id));

        if (input.hiddenTestCases.length > 0) {
          await tx.insert(codingHiddenTestCases).values(
            input.hiddenTestCases.map((tc, index) => ({
              questionId: existing.id,
              orderIndex: index,
              input: tc.input,
              expectedOutput: tc.expectedOutput,
              weight: tc.weight,
              timeoutMs: tc.timeoutMs,
            })),
          );
        }
      } else {
        await tx.delete(mcqOptions).where(eq(mcqOptions.questionId, existing.id));
        await tx.insert(mcqOptions).values(
          input.options.map((text, index) => ({
            questionId: existing.id,
            optionIndex: index,
            label: MCQ_OPTION_LABELS[index],
            text,
          })),
        );

        await tx
          .insert(mcqAnswerKeys)
          .values({
            questionId: existing.id,
            correctOptionIndex: input.correctOptionIndex,
            explanation: input.explanation,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: mcqAnswerKeys.questionId,
            set: {
              correctOptionIndex: input.correctOptionIndex,
              explanation: input.explanation,
              updatedAt: new Date(),
            },
          });
      }

      return existing.id;
    });

    if (!updated) return null;
    return await getQuestionDetailInOrg(organizationId, updated, true);
  } catch (error) {
    if (error instanceof Error && error.message === 'TYPE_MISMATCH') {
      throw error;
    }
    console.error('Database update question failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteQuestionIfEligible(
  organizationId: string,
  questionId: string,
): Promise<{ deleted: true } | { deleted: false; reason: 'NOT_FOUND' | 'IN_USE' }> {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(questions)
        .where(and(eq(questions.id, questionId), eq(questions.organizationId, organizationId)))
        .limit(1);

      if (!existing) return { deleted: false as const, reason: 'NOT_FOUND' as const };

      const [usage] = await tx
        .select({ usageCount: count() })
        .from(assessmentQuestions)
        .where(eq(assessmentQuestions.questionId, existing.id));

      if (Number(usage?.usageCount ?? 0) > 0) {
        return { deleted: false as const, reason: 'IN_USE' as const };
      }

      await tx.delete(questions).where(eq(questions.id, existing.id));
      return { deleted: true as const };
    });
  } catch (error) {
    console.error('Database delete question failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
