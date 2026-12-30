# Backend Edge Cases

Open this file only when the change involves one of the headings below. Answer its questions from the current contract and tests before
implementing. Paths are relative to `sites/api.arolariu.ro/`.

## Ownership and Partition Scope

- The endpoint or worker derives the caller identity from the authenticated principal, never from the request body.
- A layer that only passes an ownership or partition value through never drops, invents, or replaces it.
- The Broker chooses between a scoped read and a deliberate cross-partition read. Read `src/Invoices/Brokers/DatabaseBroker/` before
  assuming what a null partition means; it is not a convenience default. It can change cost, visibility, and ambiguity.
- Test every outcome the change can produce: owner, permitted non-owner, forbidden caller, known partition, deliberate cross-partition, and
  missing or empty result.

## Null, Missing, and Empty Results

- A Broker read may return null or translate a provider not-found into a typed exception. Check the method; the two are not interchangeable.
- A null-forgiving operator in existing code does not prove that the value is non-null.
- An empty collection is not a missing resource.
- Define one outcome per path and assert it. Turning a nullable result into an exception, or the reverse, is a contract change.

## Batch Work

Before adding a loop or bulk call, decide:

- whether it is atomic, best-effort, or stops at the first failure;
- what is already stored when a later item fails;
- whether duplicates and order matter;
- where cancellation is checked between calls.

Processing owns that policy. A provider batch API does not move it into the Broker.

## Durable Queue Work

[RFC 2003](../../../../docs/rfc/2003-the-standard-implementation.md#durable-analysis) owns the message contract, the receipt, the order of
steps, and the retry limits. Changing any of them is behavior work, not a refactor. Read constants from live source instead of copying them.

- The correlation ID, the logical attempt, and the provider's message ID, dequeue count, and pop receipt are not interchangeable.
- Make races deterministic with controlled tasks, controlled tokens, and an explicit operation list. Do not add sleeps or retries to hide an
  ordering problem.
- `InvoiceProcessingServiceCurrentArchitectureTests.cs` proves order, renewal, and replacement failure. `AzureStorageBrokerTests.cs` proves
  payload and receipt mapping.

## Partial Failure and Retries

| Failure                                         | Owner                                                  | Proof                                                                               |
| ----------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Independent capabilities succeed or fail alone  | Orchestration composes; Processing stores and requeues | Successful values survive, blocked work is explicit, and cancellation still escapes |
| A provider call fails transiently               | Foundation, through `GenerativeAnalysisRetryPolicy`    | Only approved failures retry; cancellation and invalid output do not                |
| Storage or replacement fails after the work ran | Processing                                             | The order in RFC 2003 still holds                                                   |

Do not put a generic retry around non-idempotent work. Stop and ask when no sibling shows the reliability contract you need.

## External Provider Failure

- SDK calls and response mapping stay in the Broker. Input validation, retries, and direct failure classification belong to its Foundation.
- If a Broker contract exposes a raw provider exception, the Foundation that calls it classifies it. It must not travel further.
- Provider SDK types never appear in domain contracts.
- Keep unusable provider output distinguishable from an outage.

## Cross-Context Coordination

Decide which bounded context owns the use case and its public contract. `Common` must not become a route around Management, and one context
must not import another's internal services. A new cross-context call needs approval.
