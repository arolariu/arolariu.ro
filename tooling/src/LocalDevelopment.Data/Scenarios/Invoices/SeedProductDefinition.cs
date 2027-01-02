namespace LocalDevelopment.Data.Scenarios.Invoices;

using arolariu.Backend.Domain.Invoices.DDD.ValueObjects.Allergens;
using arolariu.Backend.Domain.Invoices.DDD.ValueObjects.Categories;

internal sealed record SeedProductDefinition(
  string Name,
  decimal Quantity,
  string QuantityUnit,
  string ProductCode,
  decimal Price,
  ProductCategory? Category,
  string AllergenState,
  bool IsEdited,
  decimal TaxRate,
  IReadOnlyList<AllergenCode> AllergenCodes);
