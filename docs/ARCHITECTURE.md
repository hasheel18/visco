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

Implemented server structure: `app.js` (middleware and mount order), `server.js` (startup and graceful shutdown), `config` (validated environment settings), `routes` and `controllers` (HTTP translation), and `middleware` (JSON 404 and centralized errors). `db`, `services`, `repositories` and `validators` remain approved empty placeholders for later slices. Controllers translate HTTP; services will enforce business rules; repositories will execute parameterized SQL. Transactions will protect inventory, maintenance, financial integration and audit writes. Media operations will require compensating cleanup when database writes fail.

Separate local, staging and production databases, secrets and storage. Use environment variables, health endpoints and structured logs. No production data in development or AI prompts.
