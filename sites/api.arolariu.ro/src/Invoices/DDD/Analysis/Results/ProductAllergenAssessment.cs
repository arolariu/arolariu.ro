namespace arolariu.Backend.Domain.Invoices.DDD.Analysis.Results;

using System;
using System.Collections.Generic;

using arolariu.Backend.Domain.Invoices.DDD.Analysis.Contracts;

/// <summary>Represents the structured allergen outcome for one transient product.</summary>
public sealed record ProductAllergenAssessment
{
  /// <summary>Initializes one structured product allergen assessment.</summary>
  public ProductAllergenAssessment(
    ProductAllergenAssessmentStatus status,
    IReadOnlyList<ProductAllergenSignal> signals)
  {
    if (!Enum.IsDefined(status))
    {
      throw new ArgumentOutOfRangeException(nameof(status), status, "Status must be defined.");
    }

    Status = status;
    Signals = AnalysisContractGuards.Snapshot(signals, nameof(signals));

    if (Status == ProductAllergenAssessmentStatus.SignalsFound && Signals.Count == 0)
    {
      throw new ArgumentException("SignalsFound assessments require signals.", nameof(signals));
    }

    if (Status != ProductAllergenAssessmentStatus.SignalsFound && Signals.Count != 0)
    {
      throw new ArgumentException("Only SignalsFound assessments may contain signals.", nameof(signals));
    }
  }

  /// <summary>Gets the structured assessment status.</summary>
  public ProductAllergenAssessmentStatus Status { get; }

  /// <summary>Gets the structured allergen signals.</summary>
  public IReadOnlyList<ProductAllergenSignal> Signals { get; }

  /// <summary>Creates a signals-found assessment.</summary>
  public static ProductAllergenAssessment SignalsFound(IReadOnlyList<ProductAllergenSignal> signals) =>
    new(ProductAllergenAssessmentStatus.SignalsFound, signals);

  /// <summary>Creates a successful no-signals assessment.</summary>
  public static ProductAllergenAssessment NoSignalsInAvailableEvidence() =>
    new(ProductAllergenAssessmentStatus.NoSignalsInAvailableEvidence, []);

  /// <summary>Creates an insufficient-data assessment.</summary>
  public static ProductAllergenAssessment InsufficientData() =>
    new(ProductAllergenAssessmentStatus.InsufficientData, []);
}
