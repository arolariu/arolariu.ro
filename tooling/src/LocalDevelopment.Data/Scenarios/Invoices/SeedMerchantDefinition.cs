namespace LocalDevelopment.Data.Scenarios.Invoices;

using arolariu.Backend.Domain.Invoices.DDD.ValueObjects.Categories;

internal sealed record SeedMerchantDefinition(
  string Key,
  Guid Id,
  string OwnerKey,
  string Name,
  string Description,
  Guid ParentCompanyId,
  MerchantCategory Category,
  string CountryCode,
  string Region,
  string City,
  string StreetAddress);
