namespace arolariu.Backend.Domain.Invoices.Brokers.DocumentIntelligenceBroker;

/// <summary>
/// Represents one provider-neutral tax line extracted from a receipt scan.
/// </summary>
/// <param name="Amount">The extracted tax-amount field.</param>
/// <param name="Rate">The extracted tax-rate field.</param>
/// <param name="NetAmount">The extracted tax net-amount field.</param>
/// <param name="Description">The extracted tax-description field.</param>
/// <param name="Confidence">The extraction confidence for the tax line.</param>
public sealed record ReceiptTaxDocument(
  DocumentValue<decimal?> Amount,
  DocumentValue<decimal?> Rate,
  DocumentValue<decimal?> NetAmount,
  DocumentValue<string> Description,
  double Confidence)
{
  /// <summary>
  /// Returns a copy of the current tax line stamped with the supplied source scan index.
  /// </summary>
  /// <param name="sourceScanIndex">The zero-based input scan index.</param>
  /// <returns>A stamped copy of the current tax line.</returns>
  public ReceiptTaxDocument WithSourceScanIndex(int sourceScanIndex) =>
    new(
      Amount.WithSourceScanIndex(sourceScanIndex),
      Rate.WithSourceScanIndex(sourceScanIndex),
      NetAmount.WithSourceScanIndex(sourceScanIndex),
      Description.WithSourceScanIndex(sourceScanIndex),
      Confidence);
}
