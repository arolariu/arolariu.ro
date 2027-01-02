namespace arolariu.Backend.Domain.Invoices.DDD.Analysis.Results;

using System;
using System.Collections.Generic;

using arolariu.Backend.Domain.Invoices.DDD.Analysis.Contracts;
using arolariu.Backend.Domain.Invoices.DDD.ValueObjects.Allergens;

/// <summary>Represents one structured allergen signal for a transient product.</summary>
public sealed record ProductAllergenSignal
{
  /// <summary>Initializes one structured product allergen signal.</summary>
  public ProductAllergenSignal(
    AllergenCode code,
    ProductAllergenEvidenceTier evidenceTier,
    double confidence,
    IReadOnlyList<AllergenEvidence> evidence)
  {
    if (!Enum.IsDefined(code))
    {
      throw new ArgumentOutOfRangeException(nameof(code), code, "Code must be defined.");
    }

    if (!Enum.IsDefined(evidenceTier))
    {
      throw new ArgumentOutOfRangeException(nameof(evidenceTier), evidenceTier, "Evidence tier must be defined.");
    }

    Code = code;
    EvidenceTier = evidenceTier;
    Confidence = AnalysisContractGuards.RequireConfidence(confidence, nameof(confidence));
    Evidence = AnalysisContractGuards.Snapshot(evidence, nameof(evidence));

    if (Evidence.Count == 0)
    {
      throw new ArgumentException("Product allergen signals require evidence.", nameof(evidence));
    }
  }

  /// <summary>Gets the EU-14 allergen code.</summary>
  public AllergenCode Code { get; }

  /// <summary>Gets the structured evidence tier.</summary>
  public ProductAllergenEvidenceTier EvidenceTier { get; }

  /// <summary>Gets the confidence score.</summary>
  public double Confidence { get; }

  /// <summary>Gets the supporting evidence.</summary>
  public IReadOnlyList<AllergenEvidence> Evidence { get; }
}
