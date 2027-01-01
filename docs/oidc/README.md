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

The claim that matters most is `sub`. This is the actual value from this repo's `oidc-claims` run
on `main` (see the run's job summary):

```
repo:officialsuryaveeryadav@297990007/hardened-cicd-supply-chain@1520247112:ref:refs/heads/main
```

The numbers are the **immutable owner and repository IDs**. A trust policy that matches on them
keeps working after a rename, and it cannot be satisfied by someone who later registers the same
owner or repo name (name-squatting / repo "resurrection"). A policy written against the old
name-only form `repo:<owner>/<repo>:ref:...` **does not match** this token, so always copy the
format from a real run rather than from older blog posts.

| Trigger | `sub` claim pattern |
|---|---|
| Push to main | `repo:<owner>@<owner_id>/<repo>@<repo_id>:ref:refs/heads/main` |
| Job using a GitHub environment `production` | `repo:<owner>@<owner_id>/<repo>@<repo_id>:environment:production` |
| Pull request | `repo:<owner>@<owner_id>/<repo>@<repo_id>:pull_request` |

Scoping the trust policy to the `main` ref (or better, a protected `production` environment with
required reviewers) means a pull request, a fork, or another repository cannot assume the role.

## Common mistakes these templates avoid

- **Wildcard subjects** such as `repo:<owner>@<owner_id>/*` or `...:*`, which let any branch
  or PR (and with an org wildcard, any repo) assume the role.
- **Stale claim format.** Matching on names only (see above) either silently fails or, with
  wildcards added to "make it work", over-grants.
- **Missing audience check.** Always pin `aud` (`sts.amazonaws.com` for AWS).
- **Over-broad role permissions.** The role should do one job, e.g. upload to one bucket prefix.

Files:

- [`aws-trust-policy.json`](aws-trust-policy.json): IAM role trust policy for
  `token.actions.githubusercontent.com`, restricted to `main` of this repo.
- [`aws-deploy-job.example.yml`](aws-deploy-job.example.yml): how a deploy job would use it
  (deliberately not under `.github/workflows/`, so it never runs).
