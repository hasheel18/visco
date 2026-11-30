# ADR-0001: Free-only AI models with human supervision

- Date: 2026-11-30
- Status: Approved
- Approver: Developer

## Context

Visco is a real commercial project with cost control and accountability requirements. AI assistance accelerates work, but provider privacy and long-term free availability were not verified at the time of this decision.

## Decision

Use free-only models: primary **Hy4 flash Free (Default)**, secondary **DeepSeek V4.1 Flash Free**. Free-only AI model usage is the approved policy; paid model usage requires a formal revision or superseding ADR approved by the developer. AI remains human-supervised: the developer approves plans, edits, commands, Git writes and deployments. AI-generated reviews are advisory and never count as independent human approval.

## Preliminary evaluation

Human-supervised AI-assisted review scores were recorded before any evaluation code or tests were executed; they are qualitative observations, not execution-tested benchmarks. DeepSeek's remaining evaluation was discontinued due to slow responses. Full scores and caveats: [DEVELOPMENT_PROGRESS.md](../DEVELOPMENT_PROGRESS.md).

## Alternatives

- Paid models: rejected under the current free-only policy; adoption would require a formal revision or superseding ADR approved by the developer.
- Single model only: rejected because a secondary option is useful when the primary is unavailable.

## Consequences

- AI model usage is intended to remain free while the selected free access is available; this does not guarantee that other development tools, infrastructure or operating costs are zero.
- Evaluation confidence is limited: provider privacy and long-term free usage reliability remain unverified.
- All AI output still requires human review and the normal quality gates.

## Related

[AGENTS.md](../../AGENTS.md), [ENGINEERING_STANDARDS.md](../ENGINEERING_STANDARDS.md), [DECISIONS.md](../DECISIONS.md), [DEVELOPMENT_PROGRESS.md](../DEVELOPMENT_PROGRESS.md).
