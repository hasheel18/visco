# Technical architecture
Three-tier modular monolith in one repository.

```mermaid
flowchart TD
  C[Public customers] --> UI[React public SSR]
  A[Administrators] --> AD[React admin UI]
  UI --> API[Express REST API]
  AD --> API
  API --> S[Services and validation]
  S --> R[Repositories]
  R --> DB[(MySQL)]
  S --> M[Public Cloudinary media]
  S --> P[Private receipt storage]
```

Public and admin routes use separate layouts in one React application. Public SSR uses React Router framework mode with Vite; server integration and admin rendering were verified during the foundation. Backend will be authoritative for authentication, permissions, validation and stock calculations in later slices. The approved production topology is same-origin behind one Express process; hosting selection remains pending.

### Implemented frontend foundation (Step 08)

The local React application uses React Router framework mode with Vite and configuration-based routing (`client/app/routes.js`). Public `/` renders from a server `loader` and is server-rendered for discoverability; `/admin` is a separate layout with a client-oriented `clientLoader`/`HydrateFallback` placeholder. Global SSR remains enabled — SPA mode is not used because it would disable public SSR. The root document owns the HTML shell; separate public and admin layouts own their respective content areas. Tailwind CSS v4 is integrated through the Vite plugin with explicit source detection (`source(none)` plus `@source "../"`, relative to `app/styles/app.css`), so all current and future files under `client/app/` are scanned without depending on repository ignore context.

The frontend has an independent npm manifest (`client/package.json` + lockfile); no npm workspaces are used. Exact installed versions and responsibilities are in [TECH_STACK.md](TECH_STACK.md). The admin placeholder is unauthenticated, uses `noindex, nofollow`, and must remain local. Client-side rendering and `noindex` are not security controls.

### Implemented Express foundation (Step 09)

Development uses two loopback servers: Vite/React Router at `127.0.0.1:5173` and Express at `127.0.0.1:3001`; Vite proxies `/api` to Express and preserves HMR. Production uses one Express process from the repository root: `/api` is mounted first, then `client/build/client` static assets, then the React Router catch-all from `client/build/server/index.js` through `@react-router/express`. Build paths are resolved absolutely from `server/src/config/`, so the Windows-style relative `assetsBuildDirectory` in the build manifest does not depend on the working directory. `GET /api/health` is a liveness-only JSON endpoint; future business APIs use `/api/v1/...`. No CORS, authentication, MySQL or business endpoints were added, and the admin route remains the unauthenticated client-oriented placeholder.

Two physical `react-router@8.5.3` copies exist (`client/node_modules` and `server/node_modules`) because the manifests are independent. Both resolve to version 8.5.3, and development and production smoke tests rendered public SSR and admin hydration assets without module-resolution failure; this reduces but does not eliminate the duplicate-instance risk. Hosting, deployment topology and full production readiness remain undecided or unverified.

Implemented server structure: `app.js` (middleware and mount order), `server.js` (startup and graceful shutdown), `config` (validated environment settings), `routes` and `controllers` (HTTP translation), and `middleware` (JSON 404 and centralized errors). `services`, `repositories` and `validators` remain approved empty placeholders for later slices. The `db` directory was implemented in Step 10 (see below). Controllers translate HTTP; services will enforce business rules; repositories will execute parameterized SQL. Transactions will protect inventory, maintenance, financial integration and audit writes. Media operations will require compensating cleanup when database writes fail.

### Implemented MySQL database foundation (Step 10)

`server/src/config/index.js` exposes `loadDbConfig()` separately from `loadConfig()`, so DB passwords are never attached to `app.locals.config`. `server/.env.example` contains placeholders only; real values stay in ignored `.env` files. Two credential sets are required: a least-privilege runtime DML account used by `server/src/db/pool.js`, and a separate DDL-capable migration account (`DB_MIGRATION_USER` / `DB_MIGRATION_PASSWORD`) used only by the migration runner. Secrets are never logged.

The `mysql2/promise` pool is created lazily by `createDbPool()`; importing the module creates no pool. The singleton `dbPool` provides `getPool(config)`, a `SELECT 1` `ping()`, and `closePool()`, which is awaited by `server.js` shutdown after the HTTP server closes. The liveness-only `/api/health` contract is unchanged and never claims a database dependency.

`server/src/db/migrations.js` discovers ordered `database/migrations/NNNN_name.up.sql` / `.down.sql` files, stores SHA-256 checksums of applied up-SQL, and maintains the infrastructure `schema_migrations` and `schema_migrations_state` tables. A `visco_migrations` MySQL advisory lock is held for the whole run and released in `finally`. Version validation requires MySQL 8.0.16 or newer. DDL is applied statement by statement without a fake transaction: each migration sets an autocommitted in-progress marker before its first statement, clears it only after the ledger insert succeeds, and any failure marks the database DIRTY. A later run finding an abandoned marker or partial DDL marks DIRTY and refuses execution; there is no automatic rerun, rollback or repair. `npm run migrate:status` and `npm run migrate:up` invoke `migrate-cli.js`, which reports safe, non-secret errors. Down migrations are discovered but never executed; a down path must be a separate explicitly authorized, reversible-additive slice.

The initial migration `0001_initial_business_schema.up.sql` defines the 24 approved business tables. Pool, config and runner behavior were verified with mocked `node:test` cases and static SQL validation only; no MySQL server was contacted and no migration was executed.

Separate local, staging and production databases, secrets and storage. Use environment variables, health endpoints and structured logs. No production data in development or AI prompts.
