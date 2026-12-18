# Piece review: `validation-classification` (round 2)

Re-reviewed commit `95663e90b26d32be08bb59b8cb9bff8336e8b8bc` against the approved scope, the four acceptance criteria, and the
round-1 finding.

The prior finding is resolved. The shared `Validator` now constructs protected message exceptions, and all affected invoice and
merchant Foundation validation tests expect the intended validation exception and assert that persistence is not invoked. The
complete Domain suite passed 1333/1333, the focused Invoice Foundation suite passed 31/31, the focused Validator suite passed 2/2,
and the complete Core suite passed 136/136.

No blocking finding remains. The source and test changes preserve the existing layer direction and public API, and no plan-protected
file was modified by the implementation corrections.

```json
{
  "schemaVersion": 2,
  "pieceId": "validation-classification",
  "round": 2,
  "headSha": "95663e90b26d32be08bb59b8cb9bff8336e8b8bc",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "Validator.cs enables public and non-public binding; ValidatorTests verifies the protected constructor and exact safe message."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "InvoiceStorageFoundationServiceTests requires exactly InvoiceFoundationValidationException for empty-owner and null-scan inputs."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "Affected invoice and merchant validation tests assert the broker is never called; the full Domain suite passed 1333/1333."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "InvoiceStorageFoundationServiceTests verifies a valid invoice reaches CreateInvoiceAsync exactly once; the focused suite passed 31/31."
    }
  ],
  "findings": []
}
```
