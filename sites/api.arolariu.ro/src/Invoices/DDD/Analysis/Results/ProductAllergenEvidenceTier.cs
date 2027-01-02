namespace arolariu.Backend.Domain.Invoices.DDD.Analysis.Results;

using System.Text.Json.Serialization;

using arolariu.Backend.Domain.Invoices.Serialization;

/// <summary>Describes one structured product allergen evidence tier.</summary>
[JsonConverter(typeof(StrictStringEnumConverter<ProductAllergenEvidenceTier>))]
public enum ProductAllergenEvidenceTier
{
  /// <summary>The allergen was explicitly declared.</summary>
  [JsonStringEnumMemberName("declared")]
  Declared,

  /// <summary>The allergen is strongly suggested.</summary>
  [JsonStringEnumMemberName("likely")]
  Likely,

  /// <summary>The allergen is weakly suggested.</summary>
  [JsonStringEnumMemberName("possible")]
  Possible,
}
