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

Public and admin routes use separate layouts in one React application. Public SSR uses React Router framework mode with Vite; prove server integration and admin rendering during foundation. Backend is authoritative for authentication, permissions, validation and stock calculations. Prefer same-origin deployment for cookie security; topology pending hosting selection.

### Implemented frontend foundation (Step 08)

The local React application uses React Router framework mode with Vite and configuration-based routing (`client/app/routes.js`). Public `/` renders from a server `loader` and is server-rendered for discoverability; `/admin` is a separate layout with a client-oriented `clientLoader`/`HydrateFallback` placeholder. Global SSR remains enabled — SPA mode is not used because it would disable public SSR. The root document owns the HTML shell; separate public and admin layouts own their respective content areas. Tailwind CSS v4 is integrated through the Vite plugin with explicit source detection (`source(none)` plus `@source "../"`, relative to `app/styles/app.css`), so all current and future files under `client/app/` are scanned without depending on repository ignore context.

The frontend has an independent npm manifest (`client/package.json` + lockfile); no npm workspaces are used. Exact installed versions and responsibilities are in [TECH_STACK.md](TECH_STACK.md). The admin placeholder is unauthenticated, uses `noindex, nofollow`, and must remain local. Client-side rendering and `noindex` are not security controls.

Express, MySQL, authentication and business APIs are **not** implemented. Step 09 will mount the React Router build (`client/build/server/index.js` plus `client/build/client`) behind Express using `@react-router/express`; possible duplicate `react-router` installations across independent manifests remain an integration risk, and the hosting/topology decision is still pending. This foundation does not establish production readiness or full accessibility compliance.

Proposed server structure: routes, controllers, services, repositories, middleware, validators, config. Controllers translate HTTP; services enforce business rules; repositories execute parameterized SQL. Transactions protect inventory, maintenance, financial integration and audit writes. Media operations require compensating cleanup when database writes fail.

Separate local, staging and production databases, secrets and storage. Use environment variables, health endpoints and structured logs. No production data in development or AI prompts.
