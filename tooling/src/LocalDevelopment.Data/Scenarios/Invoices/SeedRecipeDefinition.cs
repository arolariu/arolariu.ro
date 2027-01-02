namespace LocalDevelopment.Data.Scenarios.Invoices;

using arolariu.Backend.Domain.Invoices.DDD.ValueObjects.Recipes;

internal sealed record SeedRecipeDefinition(
  string Name,
  string Description,
  int Servings,
  int PreparationMinutes,
  int CookingMinutes,
  RecipeDifficulty Difficulty,
  IReadOnlyList<SeedRecipeIngredientDefinition> PurchasedIngredients,
  IReadOnlyList<SeedPantryIngredientDefinition> PantryIngredients,
  IReadOnlyList<string> Steps);
