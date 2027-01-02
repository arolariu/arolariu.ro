namespace LocalDevelopment.Data.Scenarios.Invoices;

using arolariu.Backend.Domain.Invoices.DDD.ValueObjects.Categories;

internal sealed record SeedInvoiceDefinition(
  string Key,
  Guid Id,
  string OwnerKey,
  string Name,
  string Description,
  int DaysAgo,
  string MerchantKey,
  IReadOnlyList<string> SharedWith,
  string CurrencyCode,
  string PaymentType,
  decimal TotalAmount,
  decimal TaxAmount,
  bool IsImportant,
  bool IsSoftDeleted,
  InvoiceCategory? Category,
  IReadOnlyList<SeedProductDefinition> Products,
  SeedRecipeDefinition? Recipe,
  string? BlobKey,
  TimeOnly TransactionTimeUtc);
