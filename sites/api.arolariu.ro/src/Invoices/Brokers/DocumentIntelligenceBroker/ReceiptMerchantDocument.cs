namespace arolariu.Backend.Domain.Invoices.Brokers.DocumentIntelligenceBroker;

/// <summary>
/// Represents the provider-neutral merchant section extracted from a receipt scan.
/// </summary>
/// <param name="Name">The extracted merchant name field.</param>
/// <param name="Address">The extracted merchant address field.</param>
/// <param name="PhoneNumber">The extracted merchant phone-number field.</param>
public sealed record ReceiptMerchantDocument(
  DocumentValue<string> Name,
  DocumentValue<string> Address,
  DocumentValue<string> PhoneNumber)
{
  /// <summary>
  /// Returns a copy of the current merchant section stamped with the supplied source scan index.
  /// </summary>
  /// <param name="sourceScanIndex">The zero-based input scan index.</param>
  /// <returns>A stamped copy of the current merchant section.</returns>
  public ReceiptMerchantDocument WithSourceScanIndex(int sourceScanIndex) =>
    new(
      Name.WithSourceScanIndex(sourceScanIndex),
      Address.WithSourceScanIndex(sourceScanIndex),
      PhoneNumber.WithSourceScanIndex(sourceScanIndex));
}
