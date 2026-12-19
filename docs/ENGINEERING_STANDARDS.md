# Engineering standards

Visco is a solo-developer, production-quality commercial application. These practices are deliberately lightweight: enough structure to protect correctness, security and maintainability without process that does not pay for itself. This file is the single authoritative source for the engineering practices listed here; other documents link to it instead of restating it.

## Authority and single-source map

`AGENTS.md` governs agent behaviour and approvals. Approved requirements (`docs/REQUIREMENTS.md`) and decisions (`docs/DECISIONS.md`) take precedence over implementation detail. Report contradictions; never silently resolve them.

Where a topic has both a design and a process aspect, the design specification stays in its existing document and this file owns only the process:

| Practice | Authoritative source |
|---|---|
| Engineering principles, conventions, conceptual module boundaries, feature flow, Git/commit/PR rules, reviews and quality gates, migration process, DoR/DoD, dependency and debt process, human-supervised AI | This file |
| Functional scope, business rules, exclusions | `docs/REQUIREMENTS.md` |
| Architecture topology and trust boundaries | `docs/ARCHITECTURE.md` |
| Security controls | `docs/SECURITY.md` |
| Testing targets and critical-scenario catalogue | `docs/TESTING.md` |
| API contract outline | `docs/API_SPECIFICATION.md` |
| Database integrity requirements | `docs/DATABASE_DESIGN.md` |
| CI/CD flow and environment topology | `docs/DEPLOYMENT.md` |
| Decision register and ADR index | `docs/DECISIONS.md` (`docs/adr/`) |
| Progress, status and technical debt log | `docs/DEVELOPMENT_PROGRESS.md` |

## 1. Design principles

- **SOLID:** keep one reason to change per module; depend on explicit contracts rather than concrete internals; controllers translate HTTP, services own business rules, repositories own SQL. Do not add abstractions until a second real use exists.
- **DRY:** remove genuine duplication of business rules and validation; prefer a shared helper over copy-paste. Do not consolidate code that is merely similar but evolves differently.
- **KISS:** choose the simplest implementation that meets the acceptance criteria; prefer readable SQL and explicit flows over clever indirection.
- **YAGNI:** build only approved scope; no speculative features, generic frameworks or unused extension points.
- **Separation of concerns:** HTTP, business rules, data access, validation and presentation stay separate; the backend remains authoritative for authentication, permissions, validation and stock calculations.

## 2. Clean code and conventions

JavaScript only (no TypeScript); consistent naming for files, functions and tests; small functions with clear responsibilities; explicit error and async handling; no dead or commented-out code; comments explain *why*, not *what*. Lint and format rules were codified in Step 11 Group 3 with root-only ESLint 9 and Prettier 3 tooling; follow the configured rules and the conventions of neighbouring code, and flag inconsistencies in review.

## 3. Modular monolithic architecture

Visco is one logical system: a modular monolithic backend and one React application containing public and admin layouts. No microservices or separate business services. Conceptual boundaries: routes/controllers (HTTP), services (business rules and transactions), repositories (parameterized SQL), validators/middleware (input and cross-cutting checks), config. Features may use shared infrastructure through explicit contracts but must not import another feature's internal implementation. The SSR frontend and Express backend deployment topology remains pending hosting selection; Step 08 implemented and verified local React Router framework-mode SSR. The physical folder structure was proposed and approved in Step 07 (`client/`, `server/`, `database/`, `tests/`, `docs/`) and the frontend files were implemented within it in Step 08; the current layout is recorded in [README.md](../README.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

## 4. Feature-based development and acceptance criteria

Work in vertical slices (database → API → UI → tests → documentation). GitHub Issues are the backlog: prioritize them, link each to requirement IDs (`Pxx`/`Axx` in `docs/REQUIREMENTS.md`) and to a roadmap milestone. Each issue records user-visible behaviour and acceptance criteria in Given/When/Then form, affected module, migration impact, test approach, security considerations and explicit out-of-scope items. Slices should be small enough for one reviewable PR. Use the DoR checklist before starting and the DoD checklist before claiming completion.

## 5. Git workflow

Lightweight trunk-based development: `main` is the trunk; short-lived `feature/*`, `fix/*`, `hotfix/*` and `docs/*` branches are created from `main`, merged by pull request and deleted afterwards. No direct commits or force pushes to `main`. Creation of the `main` branch-protection ruleset is developer-confirmed, with intended rules: require pull requests, restrict deletions, block force pushes, zero required approvals for solo development, require conversation resolution and no bypass actors. The configuration was reviewed and the normal pull request workflow verified through the first pull request (#1, squash-merged as `b395896`); individual branch-protection restrictions have **not** been independently enforcement-tested and must not be treated as verified controls. Zero required GitHub approvals is a platform setting and does not remove the human review requirement in section 6. A CI workflow was added in Step 11 Group 4; making it a required branch-protection status check remains a pending admin action, so manual gates apply until then. Commits use Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`, `ci:`, optional scope). Approved historical exception: the merged commit title for `b395896` did not follow the format exactly; existing Git history is preserved and the standard applies to future commits (recorded in `docs/DEVELOPMENT_PROGRESS.md`). Keep PRs focused; the PR description states what/why, acceptance-criteria evidence, test commands and actual results, migrations and rollback/recovery notes, UI screenshots where relevant, and the review checklist.

## 6. Code review and quality gates

Author self-review first, then explicit developer approval before merge. In solo development this is developer self-review plus explicit approval, **not** independent peer review; do not claim peer review has occurred. AI-assisted review is advisory and **never** counts as independent human approval. Required gates, scaled by milestone: lint and format check (once tooling is adopted), unit and integration tests, build, dependency review and secret scanning, migration verification, and E2E/accessibility checks where applicable. A failing gate blocks merge. A CI workflow was added in Step 11 Group 4; GitHub required status checks are not yet enforced, so gates remain manual or procedural until that admin action, but a failing gate still blocks merge. Gates do not replace human judgement on scope, security and business correctness.

## 7. Testing

Coverage must meaningfully exercise critical business logic — authentication and 2FA, recovery, stock transitions and concurrency, pricing and cashbook amounts, idempotency, audit writes, derived availability and authorization denials — including negative cases. Numeric targets and the critical-scenario catalogue are authoritative in `docs/TESTING.md`; a percentage alone is not evidence that critical logic is tested. Use synthetic fixtures and isolated environments; never bypass authentication, 2FA, CSRF, validation or audit controls to make a test pass. Record commands, actual results, failures and manual evidence.

## 8. Secure by design and OWASP

Security controls are authoritative in `docs/SECURITY.md`. For each feature, identify trust boundaries, who may call it and what data it touches; review OWASP Top 10 and ASVS relevance before implementation. Validate server-side, use parameterized SQL, least privilege, deny-by-default admin access, environment-based secrets and audit records for business mutations. Never use production data or secrets in development or AI prompts. Run only authorized scans and complete a security review gate before release.

## 9. API documentation and migrations

OpenAPI is the proposed standard for documenting REST API contracts; define the API contract before implementing a module and keep the versioned `/api/v1` outline and error/pagination conventions in `docs/API_SPECIFICATION.md` current. The exact OpenAPI version, documentation tooling and dependencies remain pending evaluation and approval during API setup; this standard introduces no dependency. Migrations are versioned, forward-safe by default and one concern each; never edit an applied migration. Verify each migration on a fresh database and an upgraded database with synthetic seeds only, and record verification in `docs/DEVELOPMENT_PROGRESS.md`. Write a rollback procedure where it is safe and practical; do not assume every migration can be reversed without data loss — for destructive or irreversible changes, plan forward-compatible steps and a tested restore instead.

## 10. CI/CD and environments

The pipeline flow is authoritative in `docs/DEPLOYMENT.md`; this file owns the gate policy in section 6. Keep local, staging and production environments separate with separate databases, secrets and storage. Build reproducibly from committed dependency lockfiles; no unpinned installs. Require secret scanning and dependency review in CI. Secret scanning is automated in Step 11 Group 4 with a SHA-pinned Gitleaks v3 action; GitHub Dependency Review is deferred by explicit developer approval — an **approved deviation** from this requirement, recorded in `DECISIONS.md` and `DEPLOYMENT.md`. CI does not rely on Dependabot alerts as a confirmed control. Staging deployment follows a verified merge; production deployment requires explicit human approval. Configure health checks and smoke tests. Never place secrets in the repository — use environment-level secret storage.

## 11. Architecture Decision Records

Write an ADR only for decisions that are hard to reverse or affect architecture, security or cost. Store short files in `docs/adr/NNNN-title.md` with date, status, context, options, decision, rationale, consequences and approver; keep `docs/DECISIONS.md` as the index. Do not write ADRs for trivial choices. Existing records: [ADR-0001](adr/0001-free-only-ai-models.md), [ADR-0002](adr/0002-public-github-repository.md).

## 12. Definition of ready and definition of done

**Ready:** requirement ID and acceptance criteria recorded; UI/API/migration impact known; dependencies approved; test and security approach identified; no unresolved blocker.

**Done (application changes):** acceptance criteria met; migrations verified where the task changes schema; tests written and actually passing with results recorded where the task changes behaviour; accessibility, build and other technical checks applied where relevant to the approved task; documentation updated; CI gates green (PR #9 `main` run `50372773068` and PR #10 head check `155744129307` / `main` run `50475103887` succeeded, all 15 steps with Gitleaks at step 3; required status-check enforcement not confirmed); developer self-review and explicit approval recorded, with no claim of independent peer review; no secrets introduced. Task-specific qualification does **not** weaken mandatory security or quality gates for application changes. Approved deviations are recorded explicitly.

**Done (documentation-only changes):** documentation consistency reviewed; references and links validated; approved functional scope verified unchanged; applicable security and Git checks performed; no secrets introduced.

## 13. Dependencies and technical debt

No new dependency without approval. Evaluate necessity, licence, commercial terms, maintenance status, security advisories and cost before adoption; commit lockfiles, review updates monthly and remove unused packages. ESLint and Prettier were adopted in Step 11 Group 3 as root-only dev tooling with developer approval; CI gates were added in Step 11 Group 4 and verified on the PR #9 head and `main` push. Record debt in the log in `docs/DEVELOPMENT_PROGRESS.md` with ID, priority, impact and proposed resolution; fix it in small slices rather than big-bang rewrites.

## 14. Human-supervised AI development

AI assists implementation; the human approves plans, edits, commands, Git writes and deployments. Free-only AI model usage is the approved policy — primary Hy4 flash Free (Default), secondary DeepSeek V4.1 Flash Free. Paid model usage requires a formal revision or superseding ADR approved by the developer. Never place secrets, production data or private receipts in prompts. Verify AI output through tests and human review; AI-generated reviews are advisory only. The preliminary review scores and their limitations are recorded in `docs/DEVELOPMENT_PROGRESS.md`; they are not execution-tested benchmarks. See [ADR-0001](adr/0001-free-only-ai-models.md).

## Enforcement

`AGENTS.md` requires conformance to this file. Deviations must be proposed, justified and approved in the implementation plan, then recorded in progress documentation. Contradictions between documents are reported, not silently resolved.
