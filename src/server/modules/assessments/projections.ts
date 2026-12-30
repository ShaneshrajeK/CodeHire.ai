import type {
  AssignedQuestionPublicDto,
  AssignedQuestionRecruiterDto,
  CodingDetailsPublicDto,
  HiddenTestCaseDto,
  McqAnswerKeyDto,
  McqOptionDto,
  QuestionDetailPublicDto,
  QuestionDetailRecruiterDto,
} from '../../../shared/types.ts';
import type { AssessmentRoundType, QuestionDifficulty } from '../../../shared/types.ts';

export interface SnapshotSourceItem {
  questionId: string;
  orderIndex: number;
  marks: number;
  type: AssessmentRoundType;
  title: string;
  statement: string;
  topic: string;
  difficulty: QuestionDifficulty;
  codingDetails?: CodingDetailsPublicDto;
  mcqOptions?: McqOptionDto[];
  hiddenTestCases?: HiddenTestCaseDto[];
  answerKey?: McqAnswerKeyDto;
}

export interface BuiltSnapshotPair {
  publicQuestions: AssignedQuestionPublicDto[];
  secretsPayload: {
    mcqAnswerKeys: Record<string, McqAnswerKeyDto>;
    codingHiddenTestCases: Record<string, HiddenTestCaseDto[]>;
  };
  totalMarks: number;
}

/**
 * Strips all confidential grading fields from a question detail record so it is
 * guaranteed safe for candidate-facing responses.
 */
export function toPublicQuestionDetail(
  question: QuestionDetailRecruiterDto,
): QuestionDetailPublicDto {
  const safe: QuestionDetailPublicDto = {
    id: question.id,
    organizationId: question.organizationId,
    type: question.type,
    title: question.title,
    statement: question.statement,
    topic: question.topic,
    difficulty: question.difficulty,
    defaultMarks: question.defaultMarks,
    usageCount: question.usageCount,
    canDelete: question.canDelete,
    createdAt: question.createdAt,
    updatedAt: question.updatedAt,
  };

  if (question.codingDetails) {
    safe.codingDetails = {
      constraints: question.codingDetails.constraints,
      inputFormat: question.codingDetails.inputFormat,
      outputFormat: question.codingDetails.outputFormat,
      sampleInput: question.codingDetails.sampleInput,
      sampleOutput: question.codingDetails.sampleOutput,
      starterCode: { ...question.codingDetails.starterCode },
      supportedLanguages: [...question.codingDetails.supportedLanguages],
    };
  }

  if (question.mcqOptions) {
    safe.mcqOptions = question.mcqOptions.map((opt) => ({
      optionIndex: opt.optionIndex,
      label: opt.label,
      text: opt.text,
    }));
  }

  return safe;
}

/**
 * Strips all confidential fields from an assigned assessment question projection.
 */
export function toPublicAssignedQuestion(
  item: AssignedQuestionRecruiterDto | AssignedQuestionPublicDto,
): AssignedQuestionPublicDto {
  const safe: AssignedQuestionPublicDto = {
    questionId: item.questionId,
    orderIndex: item.orderIndex,
    marks: item.marks,
    type: item.type,
    title: item.title,
    statement: item.statement,
    topic: item.topic,
    difficulty: item.difficulty,
  };

  if (item.codingDetails) {
    safe.codingDetails = {
      constraints: item.codingDetails.constraints,
      inputFormat: item.codingDetails.inputFormat,
      outputFormat: item.codingDetails.outputFormat,
      sampleInput: item.codingDetails.sampleInput,
      sampleOutput: item.codingDetails.sampleOutput,
      starterCode: { ...item.codingDetails.starterCode },
      supportedLanguages: [...item.codingDetails.supportedLanguages],
    };
  }

  if (item.mcqOptions) {
    safe.mcqOptions = item.mcqOptions.map((opt) => ({
      optionIndex: opt.optionIndex,
      label: opt.label,
      text: opt.text,
    }));
  }

  return safe;
}

/**
 * Splits assigned assessment questions into an immutable public snapshot payload
 * and a separate confidential grading secrets payload.
 * Deep-copies nested objects/arrays so subsequent mutations cannot alter snapshots.
 */
export function buildImmutableSnapshotPair(items: SnapshotSourceItem[]): BuiltSnapshotPair {
  const sorted = [...items].sort((a, b) => a.orderIndex - b.orderIndex);
  const publicQuestions: AssignedQuestionPublicDto[] = [];
  const mcqAnswerKeys: Record<string, McqAnswerKeyDto> = {};
  const codingHiddenTestCases: Record<string, HiddenTestCaseDto[]> = {};
  let totalMarks = 0;

  for (let i = 0; i < sorted.length; i += 1) {
    const item = sorted[i];
    totalMarks += item.marks;

    const pub: AssignedQuestionPublicDto = {
      questionId: item.questionId,
      orderIndex: i,
      marks: item.marks,
      type: item.type,
      title: item.title,
      statement: item.statement,
      topic: item.topic,
      difficulty: item.difficulty,
    };

    if (item.type === 'AI_CODING' && item.codingDetails) {
      pub.codingDetails = {
        constraints: item.codingDetails.constraints,
        inputFormat: item.codingDetails.inputFormat,
        outputFormat: item.codingDetails.outputFormat,
        sampleInput: item.codingDetails.sampleInput,
        sampleOutput: item.codingDetails.sampleOutput,
        starterCode: { ...item.codingDetails.starterCode },
        supportedLanguages: [...item.codingDetails.supportedLanguages],
      };
      codingHiddenTestCases[item.questionId] = (item.hiddenTestCases ?? []).map((tc, idx) => ({
        orderIndex: idx,
        input: tc.input,
        expectedOutput: tc.expectedOutput,
        weight: tc.weight,
        timeoutMs: tc.timeoutMs,
      }));
    }

    if (item.type === 'MCQ' && item.mcqOptions) {
      pub.mcqOptions = item.mcqOptions.map((opt) => ({
        optionIndex: opt.optionIndex,
        label: opt.label,
        text: opt.text,
      }));
      if (item.answerKey) {
        mcqAnswerKeys[item.questionId] = {
          correctOptionIndex: item.answerKey.correctOptionIndex,
          explanation: item.answerKey.explanation,
        };
      }
    }

    publicQuestions.push(pub);
  }

  return {
    publicQuestions,
    secretsPayload: {
      mcqAnswerKeys,
      codingHiddenTestCases,
    },
    totalMarks,
  };
}
