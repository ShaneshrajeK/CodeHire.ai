import type {
  CodeExecutionProvider,
  ExecuteCodeRequest,
  ExecutionJobHandle,
  ExecutionJobStatusResponse,
  ExecutionResultResponse,
  SupportedLanguageInfo,
} from './types.ts';

export const EXECUTION_PROVIDER_BLOCKER_SUMMARY =
  'No verified zero-cost production sandbox is configured. Public Piston is whitelist-only for non-commercial education (since Feb 15, 2026), public Judge0 CE has no SLA, and OnlineCompiler.io requires an API key plus privacy/SLA verification before live use.';

const PLANNED_LANGUAGES: SupportedLanguageInfo[] = [
  { id: 'python', label: 'Python', runtimeHint: 'Unavailable — no live sandbox configured' },
  { id: 'cpp', label: 'C++', runtimeHint: 'Unavailable — no live sandbox configured' },
  { id: 'java', label: 'Java', runtimeHint: 'Unavailable — no live sandbox configured' },
  { id: 'javascript', label: 'JavaScript', runtimeHint: 'Unavailable — no live sandbox configured' },
];

export class ExecutionProviderUnavailableError extends Error {
  readonly code = 'EXECUTION_PROVIDER_UNAVAILABLE';

  constructor(message = EXECUTION_PROVIDER_BLOCKER_SUMMARY) {
    super(message);
    this.name = 'ExecutionProviderUnavailableError';
  }
}

/**
 * Default safe runtime provider when no verified isolated sandbox is configured.
 * Refuses to execute untrusted candidate code inside the main Node.js server.
 */
export class UnavailableExecutionProvider implements CodeExecutionProvider {
  readonly providerId = 'unconfigured';
  readonly mode = 'UNAVAILABLE' as const;
  readonly isMock = false;

  async executeCode(_request: ExecuteCodeRequest): Promise<ExecutionJobHandle> {
    throw new ExecutionProviderUnavailableError();
  }

  async getJobStatus(_jobId: string): Promise<ExecutionJobStatusResponse> {
    throw new ExecutionProviderUnavailableError();
  }

  async getExecutionResult(_jobId: string): Promise<ExecutionResultResponse> {
    throw new ExecutionProviderUnavailableError();
  }

  async getSupportedLanguages(): Promise<SupportedLanguageInfo[]> {
    return PLANNED_LANGUAGES.map((lang) => ({ ...lang }));
  }
}
