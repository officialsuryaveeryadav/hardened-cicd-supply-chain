# OIDC federation templates (not deployed)

These are **templates**. This repository has no cloud account connected, and nothing here is
deployed. What *is* real and running is:

- `.github/workflows/oidc-claims.yml`, which mints a GitHub OIDC token on every push to `main` and
  prints its claims (never the token), so you can see exactly what a cloud provider would match on;
- `release.yml`, which uses the same OIDC mechanism for keyless Sigstore signing.

## Why OIDC instead of stored keys

A stored cloud key is valid until someone rotates it, works from anywhere, and leaks through logs,
forks, compromised actions or a stolen laptop. An OIDC token is minted per job, expires in minutes,
and the cloud only exchanges it for credentials when its claims match a trust policy you wrote.

The claim that matters most is `sub`. For this repo it looks like:

| Trigger | `sub` claim |
|---|---|
| Push to main | `repo:<owner>/hardened-cicd-supply-chain:ref:refs/heads/main` |
| Job using a GitHub environment `production` | `repo:<owner>/hardened-cicd-supply-chain:environment:production` |
| Pull request | `repo:<owner>/hardened-cicd-supply-chain:pull_request` |

Scoping the trust policy to the `main` ref (or better, a protected `production` environment with
required reviewers) means a pull request, a fork, or another repository cannot assume the role.

## Common mistakes these templates avoid

- **Wildcard subjects** such as `repo:<owner>/*` or `repo:<owner>/<repo>:*`, which let any branch
  or PR (and with an org wildcard, any repo) assume the role.
- **Missing audience check.** Always pin `aud` (`sts.amazonaws.com` for AWS).
- **Over-broad role permissions.** The role should do one job, e.g. upload to one bucket prefix.

Files:

- [`aws-trust-policy.json`](aws-trust-policy.json): IAM role trust policy for
  `token.actions.githubusercontent.com`, restricted to `main` of this repo.
- [`aws-deploy-job.example.yml`](aws-deploy-job.example.yml): how a deploy job would use it
  (deliberately not under `.github/workflows/`, so it never runs).
