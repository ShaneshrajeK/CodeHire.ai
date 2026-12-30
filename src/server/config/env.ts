import * as dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const emptyToUndefined = (value: unknown): unknown => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  }
  return value;
};

const normalizedLowerEnum = <T extends readonly [string, ...string[]]>(
  values: T,
  defaultValue: T[number],
) =>
  z.preprocess(
    (value) =>
      typeof value === 'string' && value.trim().length > 0 ? value.trim().toLowerCase() : undefined,
    z.enum(values).default(defaultValue),
  );

const rawEnvSchema = z.object({
  NODE_ENV: normalizedLowerEnum(['development', 'production', 'test'] as const, 'development'),
  PORT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(65535).default(3000),
  ),
  APP_URL: z.preprocess(emptyToUndefined, z.string().optional()),
  LOG_LEVEL: normalizedLowerEnum(['debug', 'info', 'warn', 'error'] as const, 'info'),

  // Discrete Cloud SQL parameters (never DATABASE_URL)
  SQL_HOST: z.preprocess(emptyToUndefined, z.string().optional()),
  SQL_USER: z.preprocess(emptyToUndefined, z.string().optional()),
  SQL_PASSWORD: z.preprocess(emptyToUndefined, z.string().optional()),
  SQL_DB_NAME: z.preprocess(emptyToUndefined, z.string().optional()),

  // AI Gateway (Groq primary open-weight; Gemini strictly optional proprietary)
  AI_PRIMARY_PROVIDER: normalizedLowerEnum(['groq', 'gemini'] as const, 'groq'),
  AI_CACHE_TTL_SECONDS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(60).max(86400 * 7).default(86400),
  ),
  GROQ_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  GROQ_MODEL_ID: z.preprocess(emptyToUndefined, z.string().optional()),
  GROQ_MODEL_LICENSE: z.preprocess(emptyToUndefined, z.string().optional()),
  GROQ_REQUEST_TIMEOUT_MS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(3000).max(60000).default(25000),
  ),
  GEMINI_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  GEMINI_MODEL_ID: z.preprocess(emptyToUndefined, z.string().optional()),
  GEMINI_MODEL_LICENSE: z.preprocess(emptyToUndefined, z.string().optional()),
  GEMINI_REQUEST_TIMEOUT_MS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(3000).max(60000).default(25000),
  ),

  // Comma-separated verified emails allowed Platform Administrator privileges
  PLATFORM_ADMIN_EMAILS: z.preprocess(emptyToUndefined, z.string().optional()),
});

export type ServerEnv = z.infer<typeof rawEnvSchema>;

export function parseServerEnv(rawEnv: Record<string, string | undefined>): ServerEnv {
  const parsed = rawEnvSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return parsed.data;
}

export const env = parseServerEnv(process.env);

export function hasNonEmptyEnv(value: string | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}
