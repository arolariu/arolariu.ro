# ASP.NET Core Minimal APIs Reference Catalog

Protocol edge cases and reasons behind `.github/instructions/backend.instructions.md`. Paths are relative to `sites/api.arolariu.ro`.

[RFC 2003](../../../docs/rfc/2003-the-standard-implementation.md) owns the boundary to Management, the role of each `InvoiceEndpoints` file,
the exception-to-HTTP table, and the cancellation rules. [RFC 2002](../../../docs/rfc/2002-opentelemetry-backend-observability.md) owns
endpoint spans and telemetry privacy.

Core.Auth endpoints use ASP.NET Core Identity directly. That is a documented exception, not a pattern for Invoices. Every change to
authentication behavior needs approval.

## Two places declare the same contract

`InvoiceEndpoints.Mappings.cs` and `InvoiceEndpoints.Metadata.cs` both describe a route. The compiler does not compare them, so check both:

- The verb and path come from `MapGroup` and the `Map*` call. They are a public contract. Do not change them as a cleanup.
- Route, query, body, and `[FromServices]` binding must match the handler's signature.
- `.Accepts`, `.Produces*`, and `[SwaggerResponse]` must list the results that the handler and the shared mapper can return, with the right
  body type.
- `.WithName`, authorization, rate limit, and request timeout belong on every route.
- A `CancellationToken` parameter is bound to the request's abort token. That is right for a read. A write ignores it and uses a write
  scope.
- Set 401 and 403 texts by what the mapper returns: 401 means that the caller is not authenticated, and 403 means that the caller is not
  allowed.

## Requests and responses

- Map a request DTO to a domain type in the endpoint, unless RFC 2003 names it as an exception.
- Return a response DTO. Never return a provider record, a domain type, or a lower-layer exception.
- Return only fields that this caller may see. For a merchant, use `MerchantResponseDto.FromMerchantForCaller`.
- Some handlers make several Management calls. Keep them working when you touch them, but put new sequencing behind Management.
- Invoices has no elevated access role. Do not build on `IsPrincipalSuperUser`. Adding such a role is security work and needs approval.

## Results

- `Created` carries the location of the new resource.
- `Accepted` means that the work was accepted or queued. Clients depend on its location and body, so keep both stable.
- `Ok`, `NoContent`, `NotFound`, `Forbid`, and `Conflict` mean different things. Do not trade one for another to simplify a handler.
- An empty collection is `Ok` with an empty list, not `NotFound`.

## Errors

- Send every exception except a cancellation to `ExceptionToHttpResultMapper`. Do not write a second status `switch`.
- Never put `exception.Message`, a type name, a stack trace, or a provider detail into a response yourself. The mapper decides what is safe.
- `ExceptionMappingHandler` is the safety net for failures outside a handler. It does not replace the handler's own cancellation check.

## Cancellation and time limits

- Catch `OperationCanceledException` before `Exception`.
- After a cancellation, start no further write and no retry.
- The CRUD route policy takes its limit from `RequestCancellation.CrudWriteBudget`, so the route and the write scope stop at the same time.
  Keep them linked when you change one.
- The analysis routes only queue work, and they use the CRUD policy and budget. A separate analysis policy is registered but not applied.
  Changing either changes observable behavior.

## Tests

Paths are relative to `tests/arolariu.Backend.Domain.Tests`:

| Contract                                | Test                                                            |
| --------------------------------------- | --------------------------------------------------------------- |
| Status codes and ProblemDetails         | `Integration/InvoiceEndpointsStatusCodeTests.cs`                |
| Client disconnect and server timeout    | `Integration/EndpointCancellationTests.cs`                      |
| Request timeout policy                  | `Integration/RequestTimeoutBehaviourTests.cs`                   |
| Binding of categories and product edits | `Integration/InvoiceCategoryHttpBindingTests.cs`                |
| Merchant list access                    | `Invoices/Endpoints/MerchantCollectionAuthorizationTests.cs`    |
| Endpoint spans                          | `Invoices/Integration/InvoiceEndpointsTelemetryPrivacyTests.cs` |
| Serialized response fields              | `Invoices/DTOs/InvoiceResponseTransportContractTests.cs`        |
