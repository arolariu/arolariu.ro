# Live Server Component Examples

Choose the example that matches the change and read it again, because data, messages, and access rules move. Paths are relative to
`sites/arolariu.ro/src/`.

| Need                                     | Read                                                                                   | Look for                                                                                                                     |
| ---------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Server page with one island              | `app/page.tsx`, `app/island.tsx`                                                       | Why the island needs the client, and that the root layout owns `main`                                                        |
| Localized content and metadata           | `app/about/page.tsx`, `app/(privacy-and-terms)/privacy-policy/page.tsx`, `metadata.ts` | The route's typed `metadata` selector and `createMetadata`; see [RFC 1004](../../../../docs/rfc/1004-metadata-seo-system.md) |
| Server data with a streaming island      | `app/domains/invoices/view-invoices/page.tsx` and `island.tsx`                         | Which data comes from the server and which from the Hook, and whether the fallback matches                                   |
| Dynamic route with parsing and not-found | `app/domains/invoices/view-invoice/[id]/page.tsx` and `not-found.tsx`                  | Awaited parameters, every failure branch, and the props that cross                                                           |
| Server redirect                          | `app/auth/page.tsx`                                                                    | A decision made before the island renders                                                                                    |
| Loading and recovery                     | `app/loading.tsx`, `app/error.tsx`, `app/_components/RouteErrorContent.tsx`            | One landmark, and retry behavior                                                                                             |

Access rules in these pages are specific to their route. Read them to find the owner, and never copy or change them as a pattern.

## Tests

| Prove                                     | Live test                                                                                |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| Landmarks, headings, links, and viewports | `app/page.spec.tsx`, `app/about/page.spec.tsx`, `app/(privacy-and-terms)/legal.spec.tsx` |
| Error recovery                            | `app/error.test.tsx`, `app/_components/RouteErrorContent.test.tsx`                       |
| Not-found                                 | `app/domains/invoices/view-invoice/[id]/not-found.test.tsx`                              |
| Metadata helper                           | `metadata.test.ts`                                                                       |
| URL state                                 | `app/domains/invoices/view-invoices/_hooks/useInvoiceFilters.test.tsx`                   |

Test the client child through its own behavior. Use Playwright when streaming, middleware, real focus, or navigation is the contract. The
[TypeScript test decisions](../../code-unit-test/references/typescript-tests.md) own the boundaries and test setup.
