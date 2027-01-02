namespace arolariu.Backend.Domain.Invoices.Brokers.DocumentIntelligenceBroker;

using System;

using arolariu.Backend.Domain.Invoices.DDD.Analysis.Contracts;

/// <summary>
/// Represents one extracted field value together with confidence and source-scan provenance.
/// </summary>
/// <typeparam name="TValue">The extracted value type.</typeparam>
public sealed record DocumentValue<TValue>
{
  /// <summary>
  /// Initializes a new instance of the <see cref="DocumentValue{TValue}"/> record.
  /// </summary>
  /// <param name="value">The extracted field value.</param>
  /// <param name="confidence">The extraction confidence in the inclusive range [0, 1].</param>
  /// <param name="sourceScanIndex">
  /// The zero-based scan index that produced the value, or -1 when provenance has not yet been stamped.
  /// </param>
  public DocumentValue(TValue? value, double confidence, int sourceScanIndex)
  {
    if (sourceScanIndex < -1)
    {
      throw new ArgumentOutOfRangeException(
        nameof(sourceScanIndex),
        sourceScanIndex,
        "Source scan index must be -1 or greater.");
    }

    AnalysisContractGuards.RequireConfidence(confidence, nameof(confidence));

    Value = value;
    Confidence = confidence;
    SourceScanIndex = sourceScanIndex;
  }

  /// <summary>
  /// Gets the extracted field value.
  /// </summary>
  public TValue? Value { get; }

  /// <summary>
  /// Gets the extraction confidence in the inclusive range [0, 1].
  /// </summary>
  public double Confidence { get; }

  /// <summary>
  /// Gets the zero-based input scan index that produced this value, or -1 before stamping.
  /// </summary>
  public int SourceScanIndex { get; }

  /// <summary>
  /// Returns a copy of the current field value stamped with the supplied source scan index.
  /// </summary>
  /// <param name="sourceScanIndex">The zero-based input scan index.</param>
  /// <returns>A stamped copy of the current field value.</returns>
  public DocumentValue<TValue> WithSourceScanIndex(int sourceScanIndex) =>
    new(Value, Confidence, sourceScanIndex);
}
