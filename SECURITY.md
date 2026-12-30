# Security Policy

## Supported versions

Security fixes go to what is currently deployed or published. Older versions are not patched separately.

| Surface                                                                                                         | Supported version                                    |
| --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `arolariu.ro`, `api.arolariu.ro`, `exp.arolariu.ro`, `cv.arolariu.ro`, `docs.arolariu.ro`, `status.arolariu.ro` | The live deployment                                  |
| `dev.arolariu.ro`                                                                                               | The live staging deployment, built from `preview`    |
| [`@arolariu/components`](https://www.npmjs.com/package/@arolariu/components)                                    | The latest npm release. Fixes ship as a new release. |
| Everything else in this repository (infrastructure, workflows, local tooling)                                   | The current `main` branch                            |

## Reporting a vulnerability

**Please do not report vulnerabilities in public issues, discussions or pull requests.**

1. Preferred: [report it privately on GitHub](https://github.com/arolariu/arolariu.ro/security/advisories/new).
2. Alternative: email <admin@arolariu.ro>.

English is preferred. Romanian is fine too.

Include as much of this as you can:

- the affected URL, package version, or source file with its commit;
- the type of issue and what an attacker could do with it;
- steps to reproduce, or a proof of concept;
- any configuration needed to trigger it.

## What to expect

- A first response within 48 hours. If you do not get one, please follow up by email in case the message was lost.
- An estimated timeline once the report is confirmed, and updates while it is being fixed.
- Public credit for your report, unless you prefer to stay anonymous.

## Testing responsibly

- Use only accounts and data that belong to you.
- If you come across someone else's data, stop, do not keep a copy, and tell us what you saw.
- Do not run denial-of-service, load or spam tests against the live services, and do not use social engineering.
- Give us a reasonable time to ship a fix before you publish details.

Problems in third-party services such as Clerk, Azure or GitHub should go to those vendors. Tell us as well if the way this project uses
them is the cause.

## Hardening suggestions

Ideas that do not describe a vulnerability, such as a stricter header or a safer default, are welcome as a
[feature request](https://github.com/arolariu/arolariu.ro/issues/new?template=feature_request.yml).
