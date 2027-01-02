namespace arolariu.Backend.Domain.Invoices.DDD.ValueObjects;

/// <summary>
/// The recipe complexity enumeration.
/// </summary>
public enum RecipeComplexity
{
  /// <summary>
  /// The recipe complexity is unknown.
  /// </summary>
  UNKNOWN = 0,

  /// <summary>
  /// The recipe is easy to prepare.
  /// </summary>
  EASY = 1,

  /// <summary>
  /// The recipe is normal to prepare.
  /// </summary>
  NORMAL = 2,

  /// <summary>
  /// The recipe is hard to prepare.
  /// </summary>
  HARD = 3
}
