# Infrastructure and Workflow Review

Use this for Bicep, deployment configuration, workflows, composite actions, or local orchestration. Read the matching instructions, RFC 0001
for workflows, the live modules and callers, and the Infrastructure Expert's approval boundaries.

## Flag: Identity, Secrets, Network, and Cost

- Wider role scope, a credential fallback, a plaintext secret, public exposure, weaker TLS, firewall, or private-link rules, or a missing
  secure parameter.
- New resources, a SKU, region, or scale change, and any replacement or deletion. State the cost direction.
- A renamed environment or identity that no longer matches the OIDC subject; the token exchange then fails.

## Flag: GitHub Actions

- Wider permissions, secrets reachable from forks, command injection, a mutable action reference or input, or untrusted artifacts and
  caches.
- Triggers, path filters, conditions, concurrency, or artifact names that no longer match between producer and consumer.
- `continue-on-error`, a condition, or an aggregation step that turns a failure into success.
- A cache key that misses its real dependency owner or restores incompatible native artifacts.

## Flag: Bicep

- Changed module composition, target scope, names, secure parameters, outputs, dependencies, or diagnostics.
- A claim that a successful compile proves a safe deployment. `what-if` and live evidence need an approved target.
- A claim about provider defaults or branch and environment protection without live evidence.

## Flag: Local Orchestration

- An implicit container engine, or changed readiness order, health meaning, persistence, bootstrap, or reset behavior.
- Hidden data or volume deletion, broad process termination, or a detached process that nobody observes.
- Readiness inferred only from a running process or container, or secrets in logs.

Corrections stay approval-gated. Version research goes through `infra-dependency-update`, and local operations go through `infra-selfhost`.
