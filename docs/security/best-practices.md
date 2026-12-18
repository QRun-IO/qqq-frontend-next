# OpenSSF Best Practices assessment

The Next UI is a public Product. On 2026-12-17 the provider returned no project for the [canonical repository](https://git.kof22.com/QRun-IO/qqq-frontend-next) or its [GitHub mirror](https://github.com/QRun-IO/qqq-frontend-next). [EX-0018](https://git.kof22.com/KofTwentyTwo/standards/pulls/65) proposes enrollment relief only. Confirm approval in the register before relying on it. A pending proposal cannot authorize release.

| Area | Evidence to review |
| --- | --- |
| Purpose, license and contributions | [Usage and build](../../README.md), [license](../../LICENSE) and [contributor guide](../../CONTRIBUTING.md) |
| Reporting and fixes | [Private channel and response commitments](../../SECURITY.md). Confirm actual triage and response times. |
| Tests | [Build](../../.gitea/workflows/build.yaml) checks types, lint, Vitest, the exported site and Maven packaging. [Fuzzing](fuzzing.md) exercises widget URL validation. |
| Analysis | Review the exact commit's [CodeQL](../../.gitea/workflows/codeql.yaml), secrets and dependency scan results. Record unresolved findings in the release checklist. |
| Distribution | Verify the signed version tag, registry artifact, checksums and SBOM against the release workflow. |

The [maintainer](../../.github/CODEOWNERS) should review this assessment by 2026-12-31, before each minor or major release and at least every 90 days. Enrollment relief ends on registration or 2027-01-16 UTC, whichever is earlier. Verify the provider's project URL and public answers before recording it in [assurance.json](assurance.json) and linking the badge from the README.
