# Piece review: `validation-classification`

Reviewed commit `7631204bb806059ca4234d8fc05a99fe11a23e01` against the approved scope and its four acceptance criteria.

All four piece criteria are satisfied by the changed source and focused tests: protected and public message constructors are
covered, an empty invoice owner produces `InvoiceFoundationValidationException`, invalid input is rejected before persistence,
and a valid invoice still reaches the broker exactly once.

The piece cannot be approved as a clean backend change because the shared `Validator` correction changes the behavior of
additional Foundation validation callers, but their existing tests still pin the old `MissingMethodException`-derived service
exception outcome. The completed implementation test run reported 9 such failures in the Domain suite, so the test project no
longer passes after the intended production behavior change. These stale tests and comments must be updated in the subsequent fix
session even though they were not listed in the original target paths.

```json
{
  "schemaVersion": 2,
  "pieceId": "validation-classification",
  "round": 1,
  "headSha": "7631204bb806059ca4234d8fc05a99fe11a23e01",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "ValidatorTests lines 36-46 verify a protected message constructor receives and preserves the requested safe message."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "InvoiceStorageFoundationServiceTests lines 121-129 require exactly InvoiceFoundationValidationException for an empty owner."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "InvoiceStorageFoundationServiceTests lines 128-154 prove CreateInvoiceAsync is never called for empty-owner and null-scan inputs."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "InvoiceStorageFoundationServiceTests lines 80-95 prove a valid invoice reaches CreateInvoiceAsync exactly once."
    }
  ],
  "findings": [
    {
      "severity": "medium",
      "path": "sites/api.arolariu.ro/src/Common/Validators/Validator.cs",
      "line": 65,
      "summary": "The shared constructor fix correctly changes all protected-message validation paths, but direct-consumer Domain tests still require obsolete service-exception outcomes.",
      "suggestion": "Update the affected invoice and merchant storage validation tests and comments to expect the intended *ValidationException outcome and verify broker non-invocation, then rerun the complete Domain suite."
    }
  ]
}
```
