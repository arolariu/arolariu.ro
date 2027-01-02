namespace arolariu.Backend.Domain.Invoices.DDD.Analysis.Results;

using System.Text.Json.Serialization;

using arolariu.Backend.Domain.Invoices.Serialization;

/// <summary>Describes one structured product allergen assessment status.</summary>
[JsonConverter(typeof(StrictStringEnumConverter<ProductAllergenAssessmentStatus>))]
public enum ProductAllergenAssessmentStatus
{
  /// <summary>One or more allergen signals were found.</summary>
  [JsonStringEnumMemberName("signalsFound")]
  SignalsFound,

  /// <summary>No signals were found in the available evidence.</summary>
  [JsonStringEnumMemberName("noSignalsInAvailableEvidence")]
  NoSignalsInAvailableEvidence,

  /// <summary>The available evidence was insufficient.</summary>
  [JsonStringEnumMemberName("insufficientData")]
  InsufficientData,
}
