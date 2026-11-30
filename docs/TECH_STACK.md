# Technology stack
| Technology | Purpose and rationale |
|---|---|
| JavaScript | Familiar language across client and server |
| React + Vite | Component UI and fast development/build tooling |
| React Router framework mode | Public SSR for discoverability; validate integration and admin client behavior |
| Tailwind CSS | Consistent responsive styling |
| Node.js + Express | Familiar modular REST backend |
| MySQL + mysql2 | Relational integrity, parameterized SQL and transactions without ORM |
| Cloudinary | Public equipment media transformations and delivery |
| Git + GitHub | Version control and review; public visibility authorized by the business owner, Proprietary — All Rights Reserved licensing; branch-protection ruleset creation confirmed, configuration reviewed and normal pull request workflow verified through PR #1 (individual restrictions not independently enforcement-tested); mandatory automated CI status checks deferred to Step 11 ([SECURITY.md](SECURITY.md), [ADR-0002](adr/0002-public-github-repository.md)) |
| GitHub Actions | Automated verification and controlled releases; mandatory quality gates and status checks deferred to Step 11 |
| OpenCode | Supervised AI development assistant; free-only models — primary Hy4 flash Free (Default), secondary DeepSeek V4.1 Flash Free. Free-only usage is the approved policy; paid use requires a formal revision or superseding ADR approved by the developer ([ADR-0001](adr/0001-free-only-ai-models.md)) |
| Motion, Lucide React, Recharts | Proposed animations, icons and charts |
| React Hook Form, Zod | Proposed form handling and validation |
| Multer + Cloudinary SDK | Proposed controlled upload integration |
| express-session, MySQL session store, Argon2id, otplib, qrcode, Helmet | Proposed authentication/security libraries |
| Nodemailer | Proposed SMTP integration |
| Vitest, React Testing Library, Supertest, Playwright | Proposed test stack |
| Pino, Sentry, UptimeRobot | Proposed logging, errors and uptime monitoring |

Visco content is Proprietary — All Rights Reserved, subject to applicable legal rights and GitHub's terms; third-party dependencies retain their respective licenses. Verify compatibility, maintenance status, licenses, commercial usage and costs before adoption. Exact versions, Docker, hosting, private receipt storage, backup storage and SMTP provider remain open. ESLint and Prettier installation is deferred to the dedicated code quality setup stage in Milestone 01 (Step 11) and requires developer approval. No new dependency without approval.
