# QQQ Next UI threat model

Reviewed 2026-12-17 for 1.0.0-RC.47. This is the technical assessment for the
maintainer’s K22-SEC-30 review.

## Product and actors

Next UI is a static web client distributed in a Maven JAR. Users browse QQQ records,
launch processes and act on dashboard rows. The application host controls the deployment
origin and remains responsible for server-side authorization.

| Actor or component | Access and trust |
| --- | --- |
| Browser user | May act only with their current session. Another tab or a copied link can contain stale state. |
| Host and identity provider | Trusted to serve the intended client, authenticate users and enforce permissions. |
| Dashboard editor, data provider and Assistant | Supply definitions, labels and proposed actions. Treat their output as data, even after publication. |

## Data flows and trust boundaries

```mermaid
flowchart LR
   User -->|input and links| Browser
   Browser <-->|redirect and callback| IdP[Identity provider]
   Browser <-->|HTTPS| QQQ[QQQ UI API v1]
   Browser <-->|preferences and navigation| Storage[Browser storage]
   Build -->|JAR and static assets| Host --> Browser
```

## External interfaces

| Interface | Direction and data | Authentication and validation |
| --- | --- | --- |
| Deployment origin, scripts and configuration | In. Static export, host options, extensions and theme | Deployment owner controls these inputs and the content security policy. |
| Sign-in and callbacks | Both. Redirect state, code and session | Validate the provider flow and PKCE state where applicable. Use the intended HTTPS origin. |
| QQQ UI API v1 | Both. Metadata, records, files, actions, dashboards and Assistant review | Server session, row and field permissions. Validate the extension before enabling navigation. |
| Browser URLs, storage, uploads and downloads | Both. Navigation state, preferences and user-selected files | Treat restored state and links as untrusted. Keep downloaded data within the user’s security boundary. |
| Maven registry | Out from CI. Web bundle, JAR and supporting evidence | Protected release tag and shared build. Check the artifact and its attestations before use. |

## Assets

Session and callback data, protected records, user intent during mutations, host origin
integrity and the packaged web application.

## Threats and controls

| ID | Boundary | STRIDE | Threat | Likelihood | Impact | Control | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | Login | Spoofing | A forged redirect binds the wrong account. | Low | High | Verify callback state and the configured identity provider. Test expired and cancelled sign-ins. | Provider dependent |
| T2 | Navigation | Tampering | An untrusted URL or row key changes the target. | Medium | High | Use the standard record route for validated targets. Preserve noninteractive rows and apply safe URL rules to links. | Tested |
| T3 | Process | Repudiation | A user disputes an edit or publication. | Medium | High | Use signed-in QQQ processes and inspect actor and revision records at the host. | Host check |
| T4 | Browser | Information disclosure | A second user sees a previous session’s data or downloads. | Medium | High | Clear session state on sign-out and protect exports. Exercise role changes and browser Back. | Residual |
| T5 | Rendering | Denial of service | A large or repeatedly refreshed dataset exhausts a tab. | Medium | Medium | Use record paging and bounded host query budgets. Verify recovery from interrupted loads. | Residual |
| T6 | Table access | Elevation of privilege | A shared dashboard reveals a restricted record. | Medium | High | The record view fetches the target through QQQ under the active session. Recheck row and field permissions. | Host check |

## Residual risks and release decision

Host scripts and trusted theme configuration can affect the whole origin. Review
[the web security assessment](next-ui-review.md) and deployment CSP. EX-0018 and EX-0019
apply only to enrollment and runner registration respectively. Verify provenance and the
SBOM before releasing the JAR.

Review the [reporting policy](../../SECURITY.md) and [fuzzing evidence](fuzzing.md)
before release. Review the
[dashboard component](../../src/components/dashboards/MyDashboards.tsx) and
[row click handling](../../src/lib/hooks/use-row-click.ts).

## Review log

| Date | Candidate | Reviewer | Review |
| --- | --- | --- | --- |
| 2026-12-17 | 1.0.0-RC.47 | OpenAI Codex under maintainer direction | Compared with RC.46. Reviewed linked table rows, keyboard and pointer activation, Back navigation, URL fuzzing and the Gitea Maven publication path. |
