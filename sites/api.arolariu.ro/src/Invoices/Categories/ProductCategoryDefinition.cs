namespace arolariu.Backend.Domain.Invoices.Categories;

using arolariu.Backend.Domain.Invoices.DDD.ValueObjects.Categories;

internal sealed record ProductCategoryDefinition(ProductCategory Id, string Key, string Label, bool IsFood);
