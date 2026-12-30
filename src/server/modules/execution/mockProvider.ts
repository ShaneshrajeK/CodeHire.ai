import crypto from 'node:crypto';
import type {
  CodeExecutionProvider,
  ExecuteCodeRequest,
  ExecutionJobHandle,
  ExecutionJobStatusResponse,
  ExecutionResultResponse,
  ExecutionTestCaseOutcome,
  SupportedLanguageInfo,
} from './types.ts';
import { DEFAULT_EXECUTION_LIMITS } from './types.ts';

export const MOCK_EXECUTION_WARNING =
  'MOCK EXECUTION — simulated in memory for development and automated tests only. Code was NOT compiled or executed in a real sandbox.';

const MOCK_SUPPORTED_LANGUAGES: SupportedLanguageInfo[] = [
  { id: 'python', label: 'Python', runtimeHint: 'Simulated (not executed)' },
  { id: 'cpp', label: 'C++', runtimeHint: 'Simulated (not executed)' },
  { id: 'java', label: 'Java', runtimeHint: 'Simulated (not executed)' },
  { id: 'javascript', label: 'JavaScript', runtimeHint: 'Simulated (not executed)' },
  { id: 'typescript', label: 'TypeScript', runtimeHint: 'Simulated (not executed)' },
  { id: 'c', label: 'C', runtimeHint: 'Simulated (not executed)' },
];

/**
 * Deterministic in-memory MockExecutionProvider for automated tests and local development.
 *
 * SECURITY: Never uses eval(), new Function(), child_process, Docker sockets, or network calls.
 * Every response is stamped with isMock: true and executionMode: 'MOCK'.
 */
export class MockExecutionProvider implements CodeExecutionProvider {
  readonly providerId = 'mock-execution-provider';
  readonly mode = 'MOCK' as const;
  readonly isMock = true;

  private readonly jobs = new Map<string, ExecutionResultResponse>();

  async executeCode(request: ExecuteCodeRequest): Promise<ExecutionJobHandle> {
    const jobId = `mock_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const limits = {
      ...DEFAULT_EXECUTION_LIMITS,
      ...request.limits,
      networkEnabled: false as const,
    };

    const code = request.sourceCode ?? '';
    const isCompileError = code.includes('MOCK_COMPILE_ERROR');
    const isTimeout = !isCompileError && code.includes('MOCK_TIMEOUT');
    const isAllFail = !isCompileError && !isTimeout && code.includes('MOCK_FAIL');
    const isPartial = !isCompileError && !isTimeout && !isAllFail && code.includes('MOCK_PARTIAL');

    const testCaseResults: ExecutionTestCaseOutcome[] = request.testCases.map((tc, index) => {
      if (isCompileError) {
        return {
          orderIndex: tc.orderIndex,
          visibility: tc.visibility,
          passed: false,
          weight: tc.weight,
          status: 'COMPILE_ERROR',
          executionTimeMs: 0,
          memoryKb: 0,
          stdout: '',
          stderr: '[MOCK] Simulated compilation error marker detected.',
          errorMessage: '[MOCK] Compilation failed.',
        };
      }

      if (isTimeout) {
        return {
          orderIndex: tc.orderIndex,
          visibility: tc.visibility,
          passed: false,
          weight: tc.weight,
          status: 'TIMEOUT',
          executionTimeMs: Math.min(tc.timeoutMs, limits.wallTimeLimitMs),
          memoryKb: 16_384,
          stdout: '',
          stderr: '[MOCK] Simulated timeout marker detected.',
          errorMessage: '[MOCK] Execution exceeded time limit.',
        };
      }

      const passed = isAllFail
        ? false
        : isPartial
          ? index < Math.ceil(request.testCases.length / 2)
          : true;

      return {
        orderIndex: tc.orderIndex,
        visibility: tc.visibility,
        passed,
        weight: tc.weight,
        status: passed ? 'MOCK_SIMULATED' : 'FAILED',
        executionTimeMs: 12 + index * 3,
        memoryKb: 24_576,
        stdout: passed ? `[MOCK] ${tc.expectedOutput}` : '[MOCK] simulated-wrong-output',
        stderr: '',
        errorMessage: passed ? undefined : '[MOCK] Simulated output mismatch.',
      };
    });

    const totalTests = testCaseResults.length;
    const passedTests = testCaseResults.filter((t) => t.passed).length;
    const totalWeight = testCaseResults.reduce((sum, t) => sum + t.weight, 0);
    const passedWeight = testCaseResults
      .filter((t) => t.passed)
      .reduce((sum, t) => sum + t.weight, 0);

    const status = isCompileError
      ? 'COMPILE_ERROR'
      : isTimeout
        ? 'TIMEOUT'
        : 'MOCK_SIMULATED';

    const result: ExecutionResultResponse = {
      jobId,
      providerId: this.providerId,
      executionMode: 'MOCK',
      isMock: true,
      status,
      passedTests,
      totalTests,
      passedWeight,
      totalWeight,
      maxExecutionTimeMs:
        testCaseResults.length > 0
          ? Math.max(...testCaseResults.map((t) => t.executionTimeMs ?? 0))
          : 0,
      maxMemoryKb:
        testCaseResults.length > 0
          ? Math.max(...testCaseResults.map((t) => t.memoryKb ?? 0))
          : 0,
      compileOutput: isCompileError ? '[MOCK] Simulated syntax/compile error.' : null,
      testCaseResults,
      completedAt: now,
      warning: MOCK_EXECUTION_WARNING,
    };

    this.jobs.set(jobId, result);

    return {
      jobId,
      providerId: this.providerId,
      executionMode: 'MOCK',
      isMock: true,
      status,
      submittedAt: now,
      warning: MOCK_EXECUTION_WARNING,
    };
  }

  async getJobStatus(jobId: string): Promise<ExecutionJobStatusResponse> {
    const job = this.jobs.get(jobId);
    if (!job) {
      throw new Error(`MOCK execution job '${jobId}' not found.`);
    }
    return {
      jobId: job.jobId,
      providerId: this.providerId,
      executionMode: 'MOCK',
      isMock: true,
      status: job.status,
      updatedAt: job.completedAt,
      warning: MOCK_EXECUTION_WARNING,
    };
  }

  async getExecutionResult(jobId: string): Promise<ExecutionResultResponse> {
    const job = this.jobs.get(jobId);
    if (!job) {
      throw new Error(`MOCK execution job '${jobId}' not found.`);
    }
    return {
      ...job,
      testCaseResults: job.testCaseResults.map((tc) => ({ ...tc })),
    };
  }

  async getSupportedLanguages(): Promise<SupportedLanguageInfo[]> {
    return MOCK_SUPPORTED_LANGUAGES.map((lang) => ({ ...lang }));
  }
}
