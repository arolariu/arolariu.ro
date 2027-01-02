namespace arolariu.Backend.Domain.Invoices.Brokers.DocumentIntelligenceBroker;

/// <summary>
/// Represents one provider-neutral product line extracted from a receipt scan.
/// </summary>
/// <param name="Name">The extracted product-name field.</param>
/// <param name="Quantity">The extracted quantity field.</param>
/// <param name="QuantityUnit">The extracted quantity-unit field.</param>
/// <param name="ProductCode">The extracted product-code field.</param>
/// <param name="Price">The extracted unit-price field.</param>
/// <param name="TotalPrice">The extracted total-price field.</param>
/// <param name="Confidence">The extraction confidence for the product line.</param>
public sealed record ReceiptProductDocument(
  DocumentValue<string> Name,
  DocumentValue<decimal?> Quantity,
  DocumentValue<string> QuantityUnit,
  DocumentValue<string> ProductCode,
  DocumentValue<decimal?> Price,
  DocumentValue<decimal?> TotalPrice,
  double Confidence)
{
  /// <summary>
  /// Returns a copy of the current product line stamped with the supplied source scan index.
  /// </summary>
  /// <param name="sourceScanIndex">The zero-based input scan index.</param>
  /// <returns>A stamped copy of the current product line.</returns>
  public ReceiptProductDocument WithSourceScanIndex(int sourceScanIndex) =>
    new(
      Name.WithSourceScanIndex(sourceScanIndex),
      Quantity.WithSourceScanIndex(sourceScanIndex),
      QuantityUnit.WithSourceScanIndex(sourceScanIndex),
      ProductCode.WithSourceScanIndex(sourceScanIndex),
      Price.WithSourceScanIndex(sourceScanIndex),
      TotalPrice.WithSourceScanIndex(sourceScanIndex),
      Confidence);
}
