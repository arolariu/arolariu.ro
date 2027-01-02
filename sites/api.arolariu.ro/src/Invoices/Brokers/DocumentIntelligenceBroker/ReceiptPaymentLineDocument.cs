namespace arolariu.Backend.Domain.Invoices.Brokers.DocumentIntelligenceBroker;

/// <summary>
/// Represents one provider-neutral payment line extracted from a receipt scan.
/// </summary>
/// <param name="Method">The extracted payment-method field.</param>
/// <param name="Amount">The extracted payment-amount field.</param>
/// <param name="Confidence">The extraction confidence for the payment line.</param>
public sealed record ReceiptPaymentLineDocument(
  DocumentValue<string> Method,
  DocumentValue<decimal?> Amount,
  double Confidence)
{
  /// <summary>
  /// Returns a copy of the current payment line stamped with the supplied source scan index.
  /// </summary>
  /// <param name="sourceScanIndex">The zero-based input scan index.</param>
  /// <returns>A stamped copy of the current payment line.</returns>
  public ReceiptPaymentLineDocument WithSourceScanIndex(int sourceScanIndex) =>
    new(
      Method.WithSourceScanIndex(sourceScanIndex),
      Amount.WithSourceScanIndex(sourceScanIndex),
      Confidence);
}
