namespace arolariu.Backend.Domain.Invoices.Categories;

using System;

internal sealed record CategoryDefinition<TCategory>(TCategory Id, string Key, string Label)
  where TCategory : struct, Enum;
