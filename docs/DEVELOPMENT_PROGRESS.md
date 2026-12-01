# Development progress

Status: planning complete; foundation/tooling verification largely complete; React/React Router/Tailwind frontend foundation implemented and verified locally. Express, MySQL, migrations, automated tests and CI are not implemented. This document does not claim production readiness.

Current milestone: 01 — Foundation.

## Milestone 01 checklist

1. **Verify project directory** — Completed.
2. **Verify development tools** — Completed for installed tool versions; compatibility and connectivity validation remain pending.
3. **Configure Git and GitHub** — Initial setup completed according to developer confirmation. Business authorization, licensing and preliminary repository inspection completed; branch-protection ruleset creation confirmed. Ruleset configuration reviewed and normal pull request workflow verified through the first pull request (#1); individual branch-protection restrictions have **not** been independently enforcement-tested. Mandatory automated CI status checks deferred to Step 11.
4. **Configure OpenCode** — Completed.
5. **Evaluate and select free AI models** — Preliminary evaluation completed.
6. **Finalize AI permissions and engineering standards** — **Completed** (developer-confirmed; results recorded below).
7. **Initialize application folder structure** — **Completed** (developer-approved and verified; results recorded below).
8. **Set up React frontend and SSR** — Implementation, verification and documentation review **complete (developer-approved subject to these corrections); Git integration pending**. The step is not fully complete until Git integration is approved.
9. **Set up Express backend** — Pending.
10. **Configure MySQL and migrations** — Pending.
11. **Configure testing and code quality** — Pending. The dedicated ESLint, Prettier and code quality setup stage belongs to Milestone 01; installation is deferred until this step and requires developer approval.
12. **Verify and commit project foundation** — Pending.

## OpenCode permission tests (completed, developer-reported)

Five permission tests were completed. These are the only tests recorded as verified:

| Test | Result |
|---|---|
| Reading project documentation | Allowed |
| Creating or modifying a test file | Approval requested; rejected; no file created |
| Executing a harmless terminal command | Approval requested; rejected |
| Reading a dummy environment file | Denied |
| Reading a dummy file outside the project directory | Denied |

Temporary test files were removed according to developer confirmation. `.pem`/`.key` read rules, Git push restrictions and alternative tool access paths were **not** independently tested. The `opencode.json` permission configuration is guidance, not a complete security sandbox.

## AI model evaluation (preliminary)

Primary model: **Hy4 flash Free (Default)**. Secondary model: **DeepSeek V4.1 Flash Free**. Free-only AI model usage is the approved policy; paid model usage requires a formal revision or superseding ADR approved by the developer.

Human-supervised AI-assisted review scores (qualitative observations, **not** execution-tested benchmarks — evaluation code and tests were not executed):

| Model | Backend | Frontend | Debugging | Combined |
|---|---|---|---|---|
| Hy4 flash Free | 91.1% | 87.8% | 86.7% | 88.5% |
| DeepSeek V4.1 Flash Free | 94.4% | — | — | — |

DeepSeek's remaining evaluation was discontinued due to slow responses. Provider privacy and long-term free usage reliability remain unverified. These scores are not performance guarantees. Decision and rationale: [ADR-0001](adr/0001-free-only-ai-models.md).

## Repository

GitHub repository visibility: **public**, authorized by the developer as business owner. Visco content is **Proprietary — All Rights Reserved**, subject to applicable legal rights, GitHub's terms and existing third-party licenses; public visibility grants no unrestricted reuse or redistribution rights. A root `LICENSE` file has been created with the approved proprietary text; copyright holder: **Dhanusha Hasheel**. License creation: completed.

Preliminary repository inspection (developer-reported, **not** a comprehensive secret scan): local Git history filename inspection found only the expected documentation files and `.gitignore`; Git ignore rules were reviewed; preliminary credential-pattern inspections of `HEAD` and of the working directory returned no matches. These checks do not guarantee the repository is free of secrets.

Branch-protection ruleset creation is confirmed. Intended rules: require pull requests, restrict deletions, block force pushes, zero required approvals for solo development, conversation resolution and no bypass actors. The configuration was reviewed and the normal pull request workflow verified through the first pull request (#1, squash-merged as `b395896`); individual branch-protection restrictions have **not** been independently enforcement-tested. Mandatory automated CI status checks are deferred to Step 11. Enabled, disabled and deferred GitHub security features are recorded authoritatively in [SECURITY.md](SECURITY.md); rationale in [ADR-0002](adr/0002-public-github-repository.md).

## Secret scanning (completed, developer-reported)

The developer installed **Gitleaks v8.30.1** via WinGet as a local development security tool; it is **not** an application dependency and is not part of CI. Commands and actual results:

| Scan | Command | Scope / timing | Result |
|---|---|---|---|
| Git history | `gitleaks git --redact --verbose --log-opts="--all" .` | 1 commit; 26,118 bytes; 261 ms | No leaks found |
| Working directory | `gitleaks dir --redact --verbose .` | 59,877 bytes; 22.2 ms | No leaks found |

These dedicated scans are distinct from the preliminary pattern inspection recorded above. They do not guarantee the repository is free of secrets. Staged Gitleaks scans passed according to developer confirmation; staged secret scanning remains a mandatory manual gate for future applicable commits until automated CI integration at Step 11. Authoritative security record: [SECURITY.md](SECURITY.md).

## Step 06 validation and integration results (completed, developer-confirmed)

| Item | Actual result |
|---|---|
| Pull request #1 | Squash-merged into `main` as `b395896` |
| Local/remote synchronization | Local `main` synchronized with `origin/main`; clean working directory verified after synchronization |
| Content equality | Content equality between `main` and the documentation branch verified |
| Branch cleanup | Local and remote documentation branches deleted (developer-confirmed) |
| Branch protection | GitHub branch-protection configuration reviewed; normal pull request workflow verified successfully |
| Secret scanning | Staged Gitleaks scans passed (developer-confirmed) |

Branch protection configuration review is distinct from independently tested enforcement: individual restrictions have **not** been independently enforcement-tested. Staged Gitleaks scans are not a guarantee that the repository is free of secrets.

Approved deviation: the merged commit title for `b395896` did not follow Conventional Commits exactly. Existing Git history is preserved; the standard applies to future commits.

## Step 07 implementation results (historical verification record; completed, developer-verified)

This section records observations at the time of Step 07. It is **not** a statement of current repository status; current status is recorded under "Current task and next step" below.

| Item | Actual result |
|---|---|
| Approved structure | Created the agreed `client/`, `server/`, `database/` and `tests/` boundaries with their leaf directories; no other directories were created |
| Placeholders | All **21** approved leaf directories contain an empty `.gitkeep`; verified present, empty and **eligible for Git tracking** (no `.gitignore` rule excludes them) |
| README | Root `README.md` redesigned with current status, planned public/admin features, technology table, architecture overview, repository tree, documentation index, workflow and licence information; no installation commands, version numbers or deployment claims |
| README review | Final read-only **10-point review passed**: heading organisation, table formatting, planned-feature labelling, technology and architecture consistency, repository tree accuracy, link resolution, licence consistency, status consistency and absence of unverified setup/deployment/version claims; **no necessary corrections identified** |
| TECH_STACK.md | Corrected only the outdated branch-protection verification statement to align with [SECURITY.md](SECURITY.md) and the Step 06 results; all other content preserved |
| Scope exclusions | **No** application source code, dependencies, package manifests, lockfiles, migrations, test specifications or CI configuration were introduced; `.gitignore`, `AGENTS.md`, `LICENSE` and `opencode.json` were not modified |
| Tests | **Not applicable** — structural/documentation-only task; no test commands were run or claimed as passed |

Verification was read-only: directory listings, `.gitkeep` inventory and emptiness checks, document reads and link-target inspection. At the time of Step 07 verification no Git commit had been made for those placeholders; they have since been committed (developer-confirmed). These statements record the historical state, not current Git status.

Step 07 note: at the time of that step, route conventions, SSR/Express topology and package management were undecided. Step 08 subsequently approved and implemented configuration-based routing, local SSR verification and independent client/server manifests; Express integration topology and cross-package dependency resolution remain open (see Step 08 results below). All Step 06 completion records and outstanding risks (untested individual branch-protection restrictions, staged secret-scanning manual gate, deferred CI gates, provider privacy and other pending decisions) remain unchanged.

## Step 08 implementation and verification results (implementation, verification and documentation review complete; Git integration pending)

### Implemented frontend foundation

| Area | Actual result |
|---|---|
| Package strategy | Independent `client/package.json` and `client/package-lock.json`; **no npm workspaces**. Exact pinned versions, `private: true`, `type: module`. See [TECH_STACK.md](TECH_STACK.md) for versions and responsibilities. |
| Routing and rendering | React Router framework mode with configuration-based `app/routes.js`; public home at `/` uses a server `loader`, admin placeholder at `/admin` uses `clientLoader` + `HydrateFallback`. Global SSR remains enabled; no SPA mode. |
| Files | `client/vite.config.js`, `client/app/root.jsx`, `client/app/routes.js`, `client/app/{layouts/public,layouts/admin,routes/public/home,routes/admin/dashboard}.jsx`, `client/app/styles/app.css`, `client/public/favicon.svg`, `client/package.json`, `client/package-lock.json`. |
| Styling | Tailwind CSS v4 via `@tailwindcss/vite`; `app.css` uses `@import "tailwindcss" source(none);` plus `@source "../"` (scans all of `client/app/`, including future routes/layouts/components). No legacy `tailwind.config.js` or PostCSS config. |
| Temporary items | `client/public/favicon.svg` is a temporary V/blue `#2563EB` foundation favicon, not final brand identity. `@react-router/serve@8.5.3` is a temporary devDependency for production-build preview and is due for removal when Express takes over in Step 09. |

### Commands used locally (for future reference; no install now)

Run from `client/`. Development binds to localhost via `server.host` in `vite.config.js` and the `--host 127.0.0.1` flag:

| Command | Purpose |
|---|---|
| `npm ci` | Reproducible install from the committed lockfile |
| `npm run dev` | Local development server at `http://127.0.0.1:5173` |
| `npm run build` | Client + SSR build into `client/build/` |
| `npm run preview` | Local production SSR preview via `react-router-serve`; set `HOST=127.0.0.1` in the shell first (PowerShell: `$env:HOST = "127.0.0.1"; npm run preview`), otherwise that server listens on all interfaces |

The unauthenticated admin placeholder is local-only; client rendering and `noindex, nofollow` metadata are **not** access controls and must not be deployed publicly.

### Tool-observed results (executed and recorded)

| Check | Actual result |
|---|---|
| `npm ls --depth=0` | Exactly the 10 approved direct dependencies at pinned versions; no missing/invalid/extraneous entries |
| `npm ls --all` | Exit 0; 57 `UNMET OPTIONAL DEPENDENCY` entries only (optional peers/platform binaries); 0 non-optional problems |
| `npm audit` (working tree and isolated copy) | `found 0 vulnerabilities`; no fixes applied |
| `npm ci` in isolated copy | `added 173 packages, audited 180 packages`; 0 vulnerabilities |
| `npm run build` (working tree and isolated copy) | Client and SSR environments built successfully; `build/client/assets/` and `build/server/index.js` generated |
| Isolated reproducibility | CSS discrepancy found: automatic detection scanned `node_modules/tailwindcss/dist/lib.*`, producing 47.59 kB / 537 selectors vs 8.15 kB / 37 selectors. Explicit `source(none)` + `@source "../"` produced identical CSS size (8,154 bytes), SHA-256 (`C7CAC5C043A8A95147C241644FCED6A448AF7899459BD3F54181DD305EAB0E1A`), selector set (37) and required utilities in both builds. Only the CSS artifact was compared; **byte-identical reproducibility of all build artifacts is not claimed**. |
| Package integrity | `client/package.json` SHA-256 `818823A3C6396B74D0E0724BF09780BB87F6B5531B46FD4B2EFEAC313F86D8DA` and `client/package-lock.json` SHA-256 `ECE7549FAE1E64C2CCBBB43CB90ACC34ECF4DC9D6BF5236623CF88A264A93D8D` unchanged throughout verification |
| Favicon build | `favicon.svg` copied to `build/client/`; SSR document references `/favicon.svg` |
| Temporary directory | `tmp/step-08-9-4-repro` verified and deleted after approval; parent `tmp/` and original `client/node_modules`/`client/build` left intact |

### Developer-confirmed manual checks (not independently re-executed)

Public SSR, admin client rendering, hydration, direct refresh, client-side navigation and smoke tests were verified successfully by the developer. A browser `/favicon.ico` 404 was observed and resolved by declaring `/favicon.svg` in the root document; no ICO tool or dependency was introduced. A direct manual request to `/favicon.ico` still has no matching asset.

### Security and integration limitations

- Admin is an unauthenticated development placeholder: no authentication, authorization, API, database or stored credentials. Client rendering and `noindex` are not security controls.
- Express integration (Step 09) remains unverified: the client build output must be resolved from `client/build`, and two independent manifests may each install `react-router@8.5.3`, risking duplicate module instances under `@react-router/express`. Rework is possible; identical pinned versions and `npm ls` checks mitigate but do not eliminate the risk.
- Automated tests, ESLint/Prettier and CI/CD remain deferred to Step 11. No full production readiness, comprehensive accessibility compliance or complete security verification is claimed.
- Staged secret scanning remains a manual gate; individual branch-protection restrictions are untested; hosting topology, API contract, physical schema, auth design and external providers remain unresolved.

The Step 08 documentation review was developer-approved subject to these final corrections. This step is **not** fully complete until Git integration is approved by the developer.

## Technical debt log

Format: ID / priority / impact / proposed resolution / status. No entries recorded yet. Record debt here as it is identified and fix it in small slices; see [ENGINEERING_STANDARDS.md](ENGINEERING_STANDARDS.md#13-dependencies-and-technical-debt).

## Current task and next step

Current task: Step 08 Git integration, **pending**. Step 08 implementation, verification and documentation review are complete (developer-approved subject to the final corrections recorded here); the step is **not** fully complete until Git integration is approved. Step 07 — Initialize application folder structure — and Step 06 — Finalize AI permissions and engineering standards — are completed (developer-approved/confirmed; results above). Human review during solo development means developer self-review and explicit approval, not independent peer review; AI-generated reviews are advisory.

Next step on approval: complete Step 08 Git integration, then proceed through the Milestone 01 checklist with Step 09 (Express backend), which requires its own approved implementation plan. Verify exact backend dependency versions and compatibility where still pending. Step 12 (verify and commit project foundation) requires explicit approval. Remaining validations: provider privacy and long-term free availability; individual branch-protection restrictions have not been independently enforcement-tested; staged Gitleaks scans passed per developer confirmation but do not guarantee an absence of secrets, and staged secret scanning remains a mandatory manual gate for future applicable commits until automated CI integration at Step 11; automated secret scanning in CI, ESLint/Prettier, automated tests, CodeQL, Dependabot version updates and mandatory CI gates at Step 11; Express integration and cross-package dependency resolution; admin authentication/authorization design. No installation, schema change or Git operation without approval.

## Session handover template

- Date / milestone / task:
- Approved scope:
- Files changed:
- Commands and actual results:
- Decisions / risks / blockers:
- Pending work:
- Next task:
- Commit status:
