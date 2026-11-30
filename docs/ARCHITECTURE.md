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

Proposed server structure: routes, controllers, services, repositories, middleware, validators, config. Controllers translate HTTP; services enforce business rules; repositories execute parameterized SQL. Transactions protect inventory, maintenance, financial integration and audit writes. Media operations require compensating cleanup when database writes fail.

Separate local, staging and production databases, secrets and storage. Use environment variables, health endpoints and structured logs. No production data in development or AI prompts.
