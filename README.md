# hardened-cicd-supply-chain

[![ci](https://github.com/officialsuryaveeryadav/hardened-cicd-supply-chain/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/officialsuryaveeryadav/hardened-cicd-supply-chain/actions/workflows/ci.yml)
[![release](https://github.com/officialsuryaveeryadav/hardened-cicd-supply-chain/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/officialsuryaveeryadav/hardened-cicd-supply-chain/actions/workflows/release.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/officialsuryaveeryadav/hardened-cicd-supply-chain/badge)](https://scorecard.dev/viewer/?uri=github.com/officialsuryaveeryadav/hardened-cicd-supply-chain)

A working reference for a **hardened GitHub Actions pipeline**: least-privilege tokens, SHA-pinned
dependencies, SAST with custom rules, SCA, secret scanning, workflow linting, an SBOM, keyless
signing and SLSA build provenance, with a separate job that verifies all of it.

Everything described here runs in this repository's own Actions tab. The "app" is a deliberately
tiny TypeScript/Express API ([`src/app.ts`](src/app.ts)); it exists so the pipeline has a real
artifact, with real third-party dependencies, to build, scan, sign and attest.

> I built this as a portfolio project to practise CI/CD and software supply-chain security hands-on.
> It is a reference implementation, not a product. Where something is only a template (cloud OIDC
> federation) or only partially enforced (egress auditing), this README says so.

## Pipeline at a glance

```
pull request / push to main ──► ci.yml (permissions: {})
   ├─ build & test         npm ci --ignore-scripts, tsc, node:test
   ├─ SAST                 Semgrep (pinned image): custom rules + their tests, registry rulesets
   ├─ secret scan          gitleaks over full git history (checksum-verified binary)
   ├─ SCA                  npm audit, npm audit signatures, dependency-review (PRs)
   └─ workflow lint        actionlint (+shellcheck), zizmor

push to main / tag ──► release.yml
   build job (contents:read, id-token:write, attestations:write)
      npm pack ─► SHA256SUMS ─► SBOM (syft, SPDX) ─► SLSA provenance attestation
               ─► SBOM attestation ─► cosign keyless signature bundle
   verify job (contents:read, attestations:read)
      checksum ─► gh attestation verify (provenance, SBOM) ─► cosign verify-blob

also: scorecard.yml (OpenSSF Scorecard), oidc-claims.yml (OIDC token claims), Dependabot
```

## Controls and the attacks they address

A fuller version with assets, entry points and what is *not* covered is in
[`docs/threat-model.md`](docs/threat-model.md).

| Control | Attack it defends against | Where |
|---|---|---|
| `permissions: {}` at workflow level, minimal per-job grants | Any compromised step inherits the token's power; default tokens are often write-all | every workflow |
| `persist-credentials: false` on checkout | Token left in `.git/config` and readable by later steps or uploaded in artifacts | every checkout |
| Actions pinned to full commit SHAs, version in a comment | **Compromised third-party action**: a moved tag runs new code with your secrets (e.g. tj-actions/changed-files, 2025) | every `uses:` |
| `$/` self-repository syntax for local reusable workflows | `./` resolves against the *caller's* workspace, so when another repo calls these workflows pinned by SHA, internal references can quietly resolve to different code; `$/` always means this repo at the running commit | `ci.yml` |
| Only `pull_request` (never `pull_request_target`) for untrusted code | **Poisoned pipeline execution / "pwn request"**: fork code running with the base repo's token and secrets | `ci.yml` |
| Untrusted context passed via `env:`, never `${{ }}` in `run:` | **Script injection** through PR titles, branch names, comments | all `run:` steps |
| Custom Semgrep rules, each with annotated tests run in CI | Catches the three workflow anti-patterns above, plus request-data-to-shell in Express code | [`semgrep-rules/`](semgrep-rules/) |
| zizmor + actionlint | Template injection, dangerous triggers, excessive permissions, unpinned uses, cache poisoning, broken shell | `reusable-workflow-lint.yml` |
| `npm ci --ignore-scripts` from lockfile; `ignore-scripts` in `.npmrc` | **Malicious dependency** executing at install time; unpinned/unexpected versions | `.npmrc`, `reusable-*.yml` |
| Single registry, explicit scope mapping for private packages | **Dependency confusion** | `.npmrc` |
| `npm audit` + `npm audit signatures` + dependency-review on PRs | Known-vulnerable packages; tampered tarballs; PRs that add vulnerable or badly licensed deps | `reusable-sca.yml` |
| Dependabot for actions and npm with a 7-day cooldown | Stale pins; adopting a freshly hijacked release before it is noticed | `.github/dependabot.yml` |
| Scanner binaries checksum-verified, Semgrep image pinned by digest, zizmor version pinned | Compromised tooling downloads | `reusable-secret-scan.yml`, `reusable-workflow-lint.yml`, `reusable-sast.yml` |
| gitleaks over full history, plus a custom org-token rule | Secrets committed (and "deleted") in history | `reusable-secret-scan.yml`, `.gitleaks.toml` |
| No cache in the release job | **Cache poisoning** into the build that gets signed | `release.yml` |
| SBOM + SLSA provenance + SBOM attestation + cosign keyless signature | **Artifact tampering**; consumers can check what was built, from which commit, by which workflow | `release.yml` |
| Separate read-only verify job | Proves the evidence actually verifies, the way a consumer would check it | `release.yml` |
| OIDC instead of stored secrets | **Long-lived credential theft**. Signing uses OIDC today; cloud access is shown as templates | `oidc-claims.yml`, [`docs/oidc/`](docs/oidc/) |
| harden-runner (audit) | Unexpected egress from the build (visibility only; see limitations) | `release.yml` |
| OpenSSF Scorecard | Ongoing external check of the repo's supply-chain posture | `scorecard.yml` |

## Verify a release yourself

Download the `release-bundle` artifact from a `release` workflow run, then (with the GitHub CLI and
cosign installed):

```bash
PKG=demo-api-0.1.0.tgz
REPO=officialsuryaveeryadav/hardened-cicd-supply-chain

sha256sum --check SHA256SUMS

# SLSA provenance: built by this repo's release workflow
gh attestation verify "$PKG" --repo "$REPO" \
  --signer-workflow "$REPO/.github/workflows/release.yml"

# SBOM attestation bound to the same digest
gh attestation verify "$PKG" --repo "$REPO" --predicate-type https://spdx.dev/Document/v2.3

# cosign keyless signature: identity is the workflow file on main, issued by GitHub's OIDC provider
cosign verify-blob "$PKG" --bundle "$PKG.sigstore.json" \
  --certificate-identity "https://github.com/$REPO/.github/workflows/release.yml@refs/heads/main" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

## Custom Semgrep rules

| Rule | Language | Finds |
|---|---|---|
| [`gha-untrusted-input-in-run`](semgrep-rules/gha-untrusted-input-in-run.yaml) | GitHub Actions YAML | Attacker-controlled `github.*` context expanded inside `run:` |
| [`gha-unpinned-action`](semgrep-rules/gha-unpinned-action.yaml) | GitHub Actions YAML | `uses:` by tag/branch instead of full SHA (actions, reusable workflows, `docker://`) |
| [`gha-pr-target-checkout-head`](semgrep-rules/gha-pr-target-checkout-head.yaml) | GitHub Actions YAML | `pull_request_target` workflows that check out the PR's code |
| [`express-request-to-child-process`](semgrep-rules/express-request-to-child-process.yaml) | TypeScript/JS (taint mode) | Express request data flowing into a shell-executing `child_process` call |

Each rule has a test file next to it (`ruleid:` = must match, `ok:` = must not). CI runs
`semgrep --test semgrep-rules/`, so a rule that regresses breaks the build.

## Run locally

```bash
npm ci
npm test          # tsc build + node:test
npm start         # http://127.0.0.1:3000/healthz
```

## Repository settings that can't live in code

Turn these on in **Settings** after forking (they're what make the checks binding):

- Ruleset / branch protection on `main`: require a PR, require the `ci` checks to pass, block force-push and deletion.
- Actions → General: "Workflow permissions" = read-only; disallow Actions from approving PRs; require approval for fork PR workflows.
- Code security: enable secret scanning push protection, Dependabot alerts, private vulnerability reporting.

## Limitations

- **Cloud OIDC is a template.** No cloud account is connected. The OIDC claims workflow and Sigstore
  signing are real; the AWS trust policy and deploy job in `docs/oidc/` are not deployed.
- **Egress is audited, not blocked.** harden-runner runs in `audit` mode on the release job only.
- **The SBOM covers the whole repo**, including dev dependencies, not only what ships in the tarball.
- **Provenance is not reproducibility.** It shows where and how the artifact was built, not that a rebuild is byte-identical.
- actionlint 1.7.12 doesn't yet understand the `$/` syntax, so that one message is ignored in `.github/actionlint.yaml`.

## License

[MIT](LICENSE)
