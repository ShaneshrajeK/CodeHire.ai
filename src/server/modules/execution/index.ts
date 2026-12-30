import { env } from '../../config/env.ts';
import type {
  ExecutionMode,
  ExecutionProvidersStatusResponse,
} from '../../../shared/types.ts';
import {
  EXECUTION_SECURITY_REQUIREMENTS,
  HOSTED_EXECUTION_PROVIDER_AUDIT,
} from './catalog.ts';
import { MockExecutionProvider } from './mockProvider.ts';
import type { CodeExecutionProvider } from './types.ts';
import {
  EXECUTION_PROVIDER_BLOCKER_SUMMARY,
  UnavailableExecutionProvider,
} from './unavailableProvider.ts';

export * from './types.ts';
export { MockExecutionProvider, MOCK_EXECUTION_WARNING } from './mockProvider.ts';
export {
  UnavailableExecutionProvider,
  ExecutionProviderUnavailableError,
  EXECUTION_PROVIDER_BLOCKER_SUMMARY,
} from './unavailableProvider.ts';
export {
  EXECUTION_SECURITY_REQUIREMENTS,
  HOSTED_EXECUTION_PROVIDER_AUDIT,
} from './catalog.ts';

const sharedUnavailableProvider = new UnavailableExecutionProvider();
const sharedMockProvider = new MockExecutionProvider();

export function isMockExecutionAllowed(): boolean {
  return env.NODE_ENV !== 'production';
}

export function getExecutionHealthStatus(): {
  defaultMode: ExecutionMode;
  realProviderConfigured: boolean;
  mockAvailableInDev: boolean;
  blockerSummary: string;
} {
  return {
    defaultMode: 'UNAVAILABLE',
    realProviderConfigured: false,
    mockAvailableInDev: isMockExecutionAllowed(),
    blockerSummary: EXECUTION_PROVIDER_BLOCKER_SUMMARY,
  };
}

/**
 * Returns the configured execution provider.
 * Always fails closed to UnavailableExecutionProvider unless mock mode is
 * explicitly requested outside production. Never silently substitutes mock for real execution.
 */
export function getCodeExecutionProvider(requestedMode: 'default' | 'mock' = 'default'): CodeExecutionProvider {
  if (requestedMode === 'mock') {
    if (!isMockExecutionAllowed()) {
      return sharedUnavailableProvider;
    }
    return sharedMockProvider;
  }
  return sharedUnavailableProvider;
}

export async function getExecutionProvidersOverview(): Promise<ExecutionProvidersStatusResponse> {
  const status = getExecutionHealthStatus();
  const languages = await sharedUnavailableProvider.getSupportedLanguages();
  return {
    ...status,
    inProcessExecutionAllowed: false,
    supportedLanguages: languages,
    securityRequirements: EXECUTION_SECURITY_REQUIREMENTS,
    auditMatrix: HOSTED_EXECUTION_PROVIDER_AUDIT,
  };
}
