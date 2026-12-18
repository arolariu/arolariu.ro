# Issue 1192 implementation plan

## Problem

GitHub Actions run `50299041054` completed with healthy backend dependencies but 18 failed Newman assertions. Frontend and CV passed.
The retained backend artifact and current source isolate three causes:

- `24 - Patch Invoice Metadata` sends unqualified keys, while
  `PatchMetadataRequestDto` permits only `user.`, `custom.`, and `import.` namespaces. The API correctly returned 400 and the
  next assertion therefore could not find `processedBy`.
- `28 - Create Merchant` creates a standalone merchant, but requests 29-32 expect collection, read, and update visibility before
  the merchant is referenced by the caller's invoice. Current endpoint policy intentionally derives merchant visibility from the
  caller's invoices. Request 34 establishes that relationship too late; its 202 response contains one referenced invoice, while
  request 35 immediately observes a stale empty cross-partition read.
- `40 - Invalid Request Body (400)` sends valid JSON that omits required invoice fields. The invoice Foundation starts classifying
  that as validation, but `Common.Validators.Validator` creates string-message exception types with a public-constructor-only
  reflection overload. The custom invoice exceptions use protected message constructors, so reflection throws before the intended
  validation wrapper can be produced and the response becomes 500.

Repository terminology and boundaries come from `docs/rfc/2001-domain-driven-design-architecture.md`,
`docs/rfc/2003-the-standard-implementation.md`, and `sites/api.arolariu.ro/AGENTS.md`. There is no repository `GLOSSARY.md`;
the accepted RFCs, local guide, and live source are therefore the glossary authority for this plan.

## Goals

- Restore the hourly backend E2E run with the existing API security and ownership contracts.
- Make semantic invalid invoice requests return a safe 400 Problem Details response.
- Make the Newman sequence prove visibility after an invoice relationship exists and avoid read-after-write timing assumptions.
- Add focused regression coverage at the validation/Foundation boundary before changing behavior.
- Keep all implementation within the Invoices endpoint/service path and the existing live collection.

## Non-goals

- Widening standalone merchant visibility or changing merchant authorization.
- Broadening metadata namespaces or changing the create-versus-patch metadata policy.
- Changing frontend, CV, infrastructure, authentication, persistence schema, or Cosmos consistency configuration.
- Reclassifying expected 4xx live requests as production incidents.

## Approach

The first piece fixes the validation exception construction so the existing Standard exception chain reaches its established
`IValidationException` marker and `ExceptionToHttpResultMapper` returns 400. The second piece repairs the live collection rather than
relaxing security: use approved metadata keys, establish the invoice-merchant relationship before visibility assertions, and allow
enough sequential work before a follow-up relationship read. Assertions will also use the successful relationship mutation response
as direct evidence instead of depending solely on an immediate replica-sensitive read.

```mermaid
flowchart LR
  A[Reproduce 500 in Validator and Invoice Foundation] --> B[Construct intended validation exception]
  B --> C[400 Problem Details regression test]
  C --> D[Repair Newman metadata and merchant sequence]
  D --> E[Run backend unit tests and live collection]
```

## Risks

- **Validation reflection changes are shared.** Exercise public and non-public message constructors and failure paths so the generic
  helper does not hide construction errors.
- **Merchant relationship assertions can be replica-sensitive.** Associate before any visibility/read/update checks, assert the
  mutation response, and do not make the first follow-up read the only proof.
- **The Postman collection mutates production data.** Preserve its production CRUD guardrail and cleanup operations, and inspect
  cleanup outcomes in the Newman report.
- **A single hourly run can hide unrelated flakiness.** Compare failed request names, statuses, and assertion deltas with run
  `50299041054` rather than treating a partial pass as complete.

## Pieces

### 1. Restore validation exception classification

Update the generic validator to instantiate the requested exception's message constructor even when the repository's custom
exception declares it non-public. Add focused tests that first reproduce the current `MissingMethodException` failure and then
prove `InvoiceStorageFoundationService` returns `InvoiceFoundationValidationException` without calling the broker for an empty
owner or invalid scan state. Preserve the exception chain consumed by The Standard and do not special-case the E2E payload in an
endpoint.

### 2. Align the live collection with current contracts

Repair `postman-collection.json` so metadata PATCH and DELETE use approved namespaced keys and matching assertions. Reorder the
standalone merchant scenario so the caller's invoice is associated before list/detail/update checks, keep the association ID
separate from earlier invoice-merchant fixtures, and delay or strengthen the relationship read after the mutation's 202 evidence.
Run the retained backend Newman contract and confirm request 24, requests 29-35, and request 40 no longer account for failures.

```json
{
  "schemaVersion": 2,
  "issueNumber": 1192,
  "summary": "Fix the shared validation exception construction that turns semantic invoice 400s into 500s, then realign the backend Newman collection with current metadata namespaces and invoice-scoped merchant visibility.",
  "goal": "Restore the hourly backend live test without weakening authorization or metadata validation contracts.",
  "nonGoals": [
    "Do not widen standalone merchant visibility.",
    "Do not broaden metadata namespaces or migrate existing metadata semantics.",
    "Do not change Cosmos consistency, frontend, CV, infrastructure, or deployment configuration."
  ],
  "constraints": [
    "Keep successful invoice and merchant API contracts backward-compatible.",
    "Keep all Invoice operations inside the existing Management-to-Broker dependency direction.",
    "Preserve production CRUD guardrails and Newman cleanup requests.",
    "Use the repository's smallest backend test project and focused filters."
  ],
  "risks": [
    {
      "risk": "The shared validator reflection change could alter unrelated exception construction failures.",
      "mitigation": "Cover public and protected message constructors plus the real Invoice Foundation validation path, with broker non-invocation asserted."
    },
    {
      "risk": "Merchant read-after-write assertions can observe a different Cosmos replica immediately after mutation.",
      "mitigation": "Assert the successful mutation response, establish association before visibility checks, and perform delayed follow-up reads only after intervening requests."
    },
    {
      "risk": "Live E2E cleanup can leave production test data when an earlier request fails.",
      "mitigation": "Retain cleanup requests and verify their final statuses and environment identifiers in the Newman artifact."
    }
  ],
  "pieces": [
    {
      "id": "validation-classification",
      "title": "Restore invoice validation classification",
      "scope": "Fix Common Validator message-exception construction and add focused regression tests proving invalid invoice aggregate input becomes the expected validation exception without invoking persistence.",
      "targetPaths": [
        "sites/api.arolariu.ro/src/Common/Validators/Validator.cs",
        "sites/api.arolariu.ro/tests/arolariu.Backend.Core.Tests/Common/Validators",
        "sites/api.arolariu.ro/tests/arolariu.Backend.Domain.Tests/Invoices/Services/Foundation/InvoiceStorageFoundationServiceTests.cs"
      ],
      "acceptanceChecks": [
        "A protected exception message constructor is instantiated with the requested safe message",
        "An empty invoice owner produces InvoiceFoundationValidationException, not MissingMethodException or a service exception",
        "The database broker is not called for invalid invoice input",
        "A valid invoice continues through to persistence"
      ],
      "verification": [
        "dotnet test sites/api.arolariu.ro/tests/arolariu.Backend.Domain.Tests/arolariu.Backend.Domain.Tests.csproj --filter FullyQualifiedName~InvoiceStorageFoundationServiceTests",
        "dotnet test sites/api.arolariu.ro/tests/arolariu.Backend.Core.Tests/arolariu.Backend.Core.Tests.csproj --filter FullyQualifiedName~ValidatorTests",
        "dotnet test sites/api.arolariu.ro/tests/arolariu.Backend.Core.Tests/arolariu.Backend.Core.Tests.csproj"
      ],
      "dependsOn": [],
      "visualEvidenceRequired": false
    },
    {
      "id": "live-contract-alignment",
      "title": "Align backend live contract fixtures",
      "scope": "Update the backend Postman collection to use approved metadata namespaces and to create invoice-scoped merchant visibility before collection, detail, update, and relationship assertions. Preserve current production authorization policy.",
      "targetPaths": [
        "sites/api.arolariu.ro/postman-collection.json"
      ],
      "acceptanceChecks": [
        "Request 24 uses matching approved keys that request 25 reads and request 26 deletes",
        "Standalone merchant list, detail, and update checks occur only after the caller invoice is associated",
        "Merchant fixture variables cannot be overwritten across unrelated scenarios",
        "The 202 association response is asserted before any delayed relationship read",
        "Request 40 returns 400 Problem Details after the validation fix"
      ],
      "verification": [
        "npm run test:e2e:backend",
        "Compare the Newman summary with run 50299041054 and verify request 24, requests 29-35, and request 40 have zero failed assertions",
        "Inspect Newman cleanup requests for successful deletion or documented idempotent outcomes"
      ],
      "dependsOn": [
        "validation-classification"
      ],
      "visualEvidenceRequired": false
    }
  ]
}
```
