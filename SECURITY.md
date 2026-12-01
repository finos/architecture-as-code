# Security Policy

This project supports responsible disclosure of security vulnerabilities and adheres to the [FINOS Security Vulnerabilities Responsible Disclosure Policy](https://community.finos.org/docs/governance/software-projects/cve-responsible-disclosure). If you believe you have found a security vulnerability in this project, we encourage and appreciate your report. Please report it privately using one of the methods below — **do not** open a public GitHub Issue or otherwise disclose it publicly.

## Reporting a Vulnerability

- **GitHub private vulnerability reporting (preferred):** Use the ["Report a vulnerability"](../../security/advisories/new) button under this repository's **Security** tab. This opens a private advisory and communication channel with the maintainers.
- **Email:** If you're unable to use GitHub's private reporting, email [calm-maintainers@lists.finos.org](mailto:calm-maintainers@lists.finos.org) and [security@finos.org](mailto:security@finos.org) with a description of the issue.

## Vulnerability Process

1. **Report the vulnerability privately** using one of the methods above.
2. The project team will acknowledge receipt, triage the report, and — if confirmed — work with you to investigate and develop a fix.
3. Once a fix is available, it will be released and the vulnerability will be publicly disclosed in accordance with the [FINOS Security Vulnerabilities Responsible Disclosure Policy](https://community.finos.org/docs/governance/software-projects/cve-responsible-disclosure).

## Supported Versions

Security fixes are always delivered as a new release. Which releases are supported, and when a release stops receiving security updates, is stated in [SUPPORT.md](SUPPORT.md).

## Threat Model

The project's threat model and attack surface analysis is maintained in [THREAT_MODEL.md](THREAT_MODEL.md).

## Dependency and Code Scanning Policy

This section is the project's policy for findings from software composition analysis (SCA) and static application security testing (SAST).

Every pull request must pass two SCA checks, and merging is blocked until each violation is addressed. The `osv-scanner` check scans every dependency tree in the repository (the root npm lockfile, and the Maven projects `calm-hub` and `calm-models`) against the OSV database and fails on any finding with a CVSS score of 5 or higher. The `dependency-review` SCA check must pass on every pull request and blocks the merge of any change that adds known vulnerabilities of moderate severity or higher or malicious dependencies. OSV Scanner also runs on `main` on every push and twice each working day. Dependabot raises alerts for npm, Maven and GitHub Actions. Dependabot security updates are off in the repository settings. Renovate raises update pull requests for outdated dependencies and fix pull requests for direct dependencies with a known vulnerability in the OSV database. Renovate cannot resolve the locked version of a workspace dependency that npm hoists to the root `node_modules` ([renovate#45331](https://github.com/renovatebot/renovate/discussions/45331)), and `renovate.json` turns off its updates of the root npm `overrides` and of the root `@typescript-eslint` packages (see the Lockfile Regeneration section of `AGENTS.md`), so those are not covered. The `OSV Fix` workflow or a maintainer fixes them, and a maintainer still triages each OSV Scanner failure.

Critical and high severity vulnerabilities in a runtime dependency must be fixed within 7 days of being reported. Medium severity vulnerabilities must be fixed within 30 days. Low severity vulnerabilities must be fixed in the next scheduled release. A dependency whose license is incompatible with Apache-2.0, or is otherwise disallowed by the license scanning workflows, must be removed or replaced before the change is merged, so that only dependencies with an approved permissive license ship in a release.

When an OSV Scanner run on `main` fails, the `OSV Fix` workflow (`.github/workflows/osv-fix.yml`) runs `npm update --package-lock-only` for each blocking npm finding and opens a pull request with the lockfile change for review. It never changes a manifest or adds a suppression. A finding it cannot fix in this way needs a maintainer. The workflow then scans every dependency tree again, as the `osv-scanner` check does. If blocking findings remain, it opens the pull request as a draft, because that check cannot pass until a maintainer adds the remaining fixes. On a pull request, the `osv-scanner` check merges the current base branch before it scans. When the OSV Scanner run on `main` passes after a failure, the `OSV Re-check` workflow (`.github/workflows/osv-recheck.yml`) re-runs the failed `osv-scanner` check of each open pull request against `main`, so a fix on `main` clears the check without a change to the pull request branch. A re-run uses the workflow of the first run, so a check that ran before the `osv-scanner` check had this merge step needs a new push to the pull request, or a close and reopen.

All SCA findings above these thresholds must be addressed before any release of the affected component, and the release is blocked until each finding is fixed or declared non-exploitable as described below. The CLI, CALM Server, CALM Hub and VS Code extension release workflows enforce this automatically: they publish only when the OSV Scanner run for the commit being released has passed. For every other component, the releasing maintainer must confirm that the latest OSV Scanner run on `main` passed before the release. CALM Lab has no release step: it is deployed from `main` when a change to it or to its dependencies merges, and `s3-lab-sync.yml` deploys only when the OSV Scanner run for that commit has passed. A finding disclosed after deployment must be fixed within the time limits above.

A finding may be suppressed only when a maintainer declares it non-exploitable for this project. The suppression must be an entry in `osv-scanner.toml`, added through a reviewed pull request, with the written justification in `reason` and a re-review date in `ignoreUntil`. A Dependabot alert for the same finding is dismissed with the same justification recorded on the alert. A suppression must be removed when the dependency is upgraded or reviewed again when its re-review date passes. Each suppression must also be published as a `not_affected` statement, with the same justification, in the OpenVEX document [`vex/calm.openvex.json`](vex/calm.openvex.json), and both files must be changed in the same pull request.

CodeQL (`.github/workflows/codeql.yml`, with the default query suite, covering every language in the repository) and Semgrep run SAST on every pull request and on a schedule against `main`. The `semgrep/ci` check must pass before a pull request can be merged, and code scanning results of high severity or above block the merge. Critical and high severity SAST findings must be fixed before merge. Medium and low severity SAST findings must be fixed, or dismissed with a documented justification, within 30 days of being raised. A SAST finding may be dismissed only when it is declared a false positive or non-exploitable, with the reason recorded on the alert.

## Secrets and Credentials

Credentials used by the project are stored only as GitHub Actions secrets: npm publishing tokens, Docker Hub credentials, Maven Central deploy credentials and the GPG signing key, the VS Code Marketplace token, AWS credentials used to publish the documentation sites and CALM Lab, the release bot's GitHub token, the Semgrep token and the NVD API key. Most are repository secrets, which GitHub does not expose to workflows triggered from forks; the NVD API key is also scoped to the `code-scan` environment. Secrets are never committed to the repository; GitHub secret scanning and push protection are enabled to enforce this. Each secret is issued with the minimum scope the workflow requires, for example an npm token that can only publish and cannot read account data. Access to secrets is limited to repository administrators. A secret is rotated when a maintainer with access leaves the project, when the workflow that uses it is retired, and immediately on any suspicion of exposure; rotation is announced on the calm-maintainers mailing list.

Maintainers are expected to protect their own GitHub accounts with two-factor authentication.

## Verifying Release Integrity and Authenticity

Releases are produced only by the automated release workflows in this repository. No maintainer publishes a package or image from a personal machine.

**npm packages** `@finos/calm-cli` and `@finos/calm-server` are published with `npm publish --provenance`. `@finos/calm-shared`, `@finos/calm-models` and `@finos/calm-widgets` are bundled into the CLI and are not published to npm. Each version carries a [SLSA provenance attestation](https://slsa.dev/provenance/v1) signed through Sigstore that names this repository, the release workflow and the commit that built it. To verify a package you have installed:

```bash
npm audit signatures
```

The command reports `verified attestations` for each `@finos` package whose registry signature and provenance attestation are valid. To confirm who published a version, open the package's version page on npmjs.com and check that the *Provenance* panel names `finos/architecture-as-code` and the workflow `.github/workflows/automated-release.yml` (`automated-release-calm-server.yml` for `@finos/calm-server`). To compare a downloaded tarball with the registry, check its integrity hash against `npm view @finos/calm-cli@<version> dist.integrity`.

**GitHub releases** for the CLI and CALM Server attach the published tarball and a CycloneDX software bill of materials (`*.cdx.json`) describing its runtime dependencies. The release workflow publishes that same tarball to npm, so its integrity hash matches the registry value above.

**Maven artifacts**: `org.finos.calm:calm-models` is published to Maven Central by `release-calm-models-maven-publish.yml` and signed with the project's GPG key. Verify the `.asc` signature that Maven Central serves next to each artifact.

**Docker images** (`finos/calm-hub` and its variants) are built and pushed by the `docker-publish-*` workflows with provenance and SBOM attestations attached to the image index. To inspect them:

```bash
docker buildx imagetools inspect finos/calm-hub:<tag> --format '{{ json .Provenance }}'
docker buildx imagetools inspect finos/calm-hub:<tag> --format '{{ json .SBOM }}'
```

The provenance names the GitHub Actions workflow and commit that produced the image. The native images (`*-native` tags) contain a compiled binary, so their SBOM lists only the base image and not the Java dependencies compiled into the binary. For the dependency list, use the SBOM of the JVM image built from the same commit.

**CALM Lab** is a static site that `s3-lab-sync.yml` builds from `main` and deploys to https://lab.calm.finos.org. Users do not install it, so there is no artifact to verify. Requests over HTTP are redirected to HTTPS.

**Experimental components.** CALMGuard and `experimental/` are experimental, as stated in [SUPPORT.md](SUPPORT.md). The release controls in this section apply to them once they are promoted out of experimental status.

## CRA Escalation (For Maintainers)

CRA stewardship: This project is supported under the Linux Foundation CRA stewardship framework. Security vulnerabilities should be reported through the mechanisms described in this file, which we will coordinate with our CRA steward. For actively exploited vulnerabilities and severe incidents that may require CRA escalation, please use the project's emergency security reporting mechanisms as appropriate. Read more at https://www.linuxfoundation.org/security .

**Project maintainers MUST escalate** the issue to the LF steward at [steward@linuxfoundation.org](mailto:steward@linuxfoundation.org) if the project experiences either of the following:

- **Actively exploited vulnerabilities:** a security vulnerability where the project has reliable evidence that a malicious actor has exploited it.
- **Severe incident:** a security compromise of the project’s own IT infrastructure.

Ordinary vulnerabilities with no evidence of exploitation are not CRA escalation events. Escalate those that are actively exploited.

---

Thank you for helping keep FINOS projects and their users secure.
