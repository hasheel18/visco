# ADR-0002: Public GitHub repository

- Date: 2026-11-30
- Status: Approved
- Approver: Developer

## Context

The developer selected public visibility for the Visco GitHub repository. Git and GitHub remain the version control and review platform; CI runs in GitHub Actions.

## Decision

The repository is public. Branch protection and pull request review are applied through the confirmed ruleset; a CI workflow was added in Step 11 Group 4 and ran successfully on PR #9 and `main`, but mandatory status checks are not confirmed as enforced in branch protection, so manual gates continue. No secrets, production data, backups, private receipts or credentials may be committed.

## Confirmed by developer

- The developer is the business owner and authorizes public repository visibility.
- Visco's own content is **Proprietary — All Rights Reserved**, subject to applicable legal rights and GitHub's terms; existing third-party licenses remain in force. Public visibility grants no unrestricted reuse or redistribution rights. The approved copyright holder is **Dhanusha Hasheel** and the approved license text is in the root [LICENSE](../../LICENSE) file, created 2026-11-30.
- Preliminary repository inspection: local Git history filename inspection found only the expected documentation files and `.gitignore`; ignore rules were reviewed; preliminary credential-pattern inspections of `HEAD` and of the working directory returned no matches. These checks are **not** a comprehensive secret scan and do not guarantee the repository is free of secrets.
- Dedicated local secret scanning: the developer installed Gitleaks v8.30.1 through WinGet as a development security tool, **not** an application dependency. The Git history scan (`gitleaks git --redact --verbose --log-opts="--all" .`; 1 commit, 26,118 bytes, 261 ms) and working directory scan (`gitleaks dir --redact --verbose .`; 59,877 bytes, 22.2 ms) each reported no leaks found. These results are not a guarantee; see [SECURITY.md](../SECURITY.md).
- First pull request #1 was squash-merged into `main` as `b395896`; local `main` was synchronized with `origin/main`, a clean working directory was verified after synchronization, content equality between `main` and the documentation branch was verified, and local and remote documentation branches were deleted (developer-confirmed). The branch-protection configuration was reviewed and the normal pull request workflow verified successfully. Staged Gitleaks scans passed (developer-confirmed). See [DEVELOPMENT_PROGRESS.md](../DEVELOPMENT_PROGRESS.md) and [SECURITY.md](../SECURITY.md).
- Creation of the `main` branch-protection ruleset is confirmed. Intended rules: require pull requests, restrict deletions, block force pushes, zero required approvals for solo development, conversation resolution and no bypass actors.
- GitHub features: private vulnerability reporting, dependency graph, Dependabot alerts, Dependabot security updates, grouped security updates, Secret Protection and push protection enabled; AI Scan, agentic autofix and Copilot Autofix disabled (developer confirmation).

The authoritative configuration record is [SECURITY.md](../SECURITY.md).

## Still pending / not independently verified

- Individual branch-protection restrictions have **not** been independently enforcement-tested; configuration review and a successful normal pull request workflow are distinct from independently tested enforcement. Do not treat untested restrictions as verified controls.
- Remaining deferred items: mandatory automated CI status checks (workflow exists and passed on PR #9/`main` but enforcement is unconfirmed), CodeQL and Dependabot version updates.
- A dedicated local Gitleaks v8.30.1 scan and staged scans have been performed (see above); neither guarantees an absence of secrets. Staged secret scanning remains a mandatory manual gate for future applicable commits (CI secret scanning passed on PR #9 and `main`).

## Alternatives

- Private repository: not selected by the developer.

## Consequences

- Wider visibility increases the importance of secret scanning, dependency review and history hygiene before further publication.
- Missing or deferred platform controls must be replaced by explicit human gates.
- Human review during solo development is developer self-review and explicit approval, not independent peer review; AI-generated reviews are advisory only.

## Related

[DEPLOYMENT.md](../DEPLOYMENT.md), [SECURITY.md](../SECURITY.md), [ENGINEERING_STANDARDS.md](../ENGINEERING_STANDARDS.md).
