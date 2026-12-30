# Database Setup Guide — Cloud SQL for PostgreSQL

## Provisioned Instance

- **Engine**: PostgreSQL (Cloud SQL Developer edition)
- **Project ID**: `herculian-myth-83zd3`
- **Region**: `asia-southeast1`
- **Instance Name**: `ai-studio-9327a7a3`
- **ORM**: Drizzle ORM (`drizzle-orm/node-postgres` + `pg`)
- **Migration Tool**: Drizzle Kit (`src/db/drizzle.config.ts`)

## Connection Rules (Critical)

1. Use **discrete environment parameters** (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) via the `pg.Pool` object constructor in `src/db/index.ts`.
2. **Never** use `DATABASE_URL` or single PostgreSQL connection strings.
3. **Never** run eager startup probes (`pool.connect()` or `SELECT 1`) on module load or server startup. Let `pg.Pool` connect lazily on real requests.
4. **Never** wrap queries in retry/reconnect loops (causes `429 RESOURCE_EXHAUSTED` against the Cloud SQL Auth Proxy).
5. `ssl: false` is expected in `src/db/drizzle.config.ts` because traffic traverses the local Cloud SQL Auth Proxy Unix socket (`/app/cloudsql/<project>:<region>:<instance>`).

## Module 1 Verified Schema

Only the minimal identity linkage table is applied in Module 1:

| Table | Column | Data Type | Notes |
| --- | --- | --- | --- |
| `users` | `id` | `integer` | Serial primary key |
| `users` | `uid` | `text` | Not null, unique Firebase Auth UID |
| `users` | `email` | `text` | Not null |
| `users` | `display_name` | `text` | Nullable |
| `users` | `created_at` | `timestamp without time zone` | Default `now()`, not null |
| `users` | `updated_at` | `timestamp without time zone` | Default `now()`, not null |

Schema creation was applied via AI Studio's `cloudsql.UpdateSchema` RPC and verified against `information_schema.columns` via `cloudsql.ExecuteSql`.

## Commands

- Generate SQL migration files under `./drizzle`:
  ```bash
  npm run db:generate
  ```
- Push schema changes in dev (requires `SQL_ADMIN_USER` and `SQL_ADMIN_PASSWORD` injected in runtime):
  ```bash
  npm run db:push
  ```
- Runtime credentials (`SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) have data read/write privileges only; `SQL_ADMIN_*` credentials exist in development only.
