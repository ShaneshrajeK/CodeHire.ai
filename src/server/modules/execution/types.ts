import type {
  ExecutionJobStatus,
  ExecutionMode,
  SupportedCodingLanguage,
} from '../../../shared/types.ts';

export interface ExecutionLimits {
  cpuTimeLimitMs: number;
  wallTimeLimitMs: number;
  memoryLimitKb: number;
  maxOutputBytes: number;
  maxProcesses: number;
  /** Always false — untrusted candidate code must never have outbound network access. */
  networkEnabled: false;
}

export const DEFAULT_EXECUTION_LIMITS: ExecutionLimits = {
  cpuTimeLimitMs: 2000,
  wallTimeLimitMs: 5000,
  memoryLimitKb: 262_144, // 256 MB
  maxOutputBytes: 65_536, // 64 KB stdout/stderr cap
  maxProcesses: 32,
  networkEnabled: false,
};

export interface ExecutionTestCase {
  orderIndex: number;
  visibility: 'VISIBLE' | 'HIDDEN';
  input: string;
  expectedOutput: string;
  weight: number;
  timeoutMs: number;
}

export interface ExecuteCodeRequest {
  language: SupportedCodingLanguage;
  sourceCode: string;
  testCases: ExecutionTestCase[];
  limits?: Partial<ExecutionLimits>;
  metadata?: {
    attemptId?: string;
    questionId?: string;
    submissionId?: string;
  };
}

export interface ExecutionJobHandle {
  jobId: string;
  providerId: string;
  executionMode: ExecutionMode;
  isMock: boolean;
  status: ExecutionJobStatus;
  submittedAt: string;
  warning?: string;
}

export interface ExecutionJobStatusResponse {
  jobId: string;
  providerId: string;
  executionMode: ExecutionMode;
  isMock: boolean;
  status: ExecutionJobStatus;
  updatedAt: string;
  warning?: string;
}

export interface ExecutionTestCaseOutcome {
  orderIndex: number;
  visibility: 'VISIBLE' | 'HIDDEN';
  passed: boolean;
  weight: number;
  status: 'PASSED' | 'FAILED' | 'TIMEOUT' | 'COMPILE_ERROR' | 'RUNTIME_ERROR' | 'MOCK_SIMULATED';
  executionTimeMs: number | null;
  memoryKb: number | null;
  stdout: string;
  stderr: string;
  errorMessage?: string;
}

export interface ExecutionResultResponse {
  jobId: string;
  providerId: string;
  executionMode: ExecutionMode;
  isMock: boolean;
  status: ExecutionJobStatus;
  passedTests: number;
  totalTests: number;
  passedWeight: number;
  totalWeight: number;
  maxExecutionTimeMs: number | null;
  maxMemoryKb: number | null;
  compileOutput: string | null;
  testCaseResults: ExecutionTestCaseOutcome[];
  completedAt: string;
  warning?: string;
}

export interface SupportedLanguageInfo {
  id: SupportedCodingLanguage;
  label: string;
  runtimeHint: string;
}

/**
 * Isolated code execution provider contract.
 * Implementations MUST run untrusted code strictly outside the main Node.js server.
 */
export interface CodeExecutionProvider {
  readonly providerId: string;
  readonly mode: ExecutionMode;
  readonly isMock: boolean;

  executeCode(request: ExecuteCodeRequest): Promise<ExecutionJobHandle>;
  getJobStatus(jobId: string): Promise<ExecutionJobStatusResponse>;
  getExecutionResult(jobId: string): Promise<ExecutionResultResponse>;
  getSupportedLanguages(): Promise<SupportedLanguageInfo[]>;
}
