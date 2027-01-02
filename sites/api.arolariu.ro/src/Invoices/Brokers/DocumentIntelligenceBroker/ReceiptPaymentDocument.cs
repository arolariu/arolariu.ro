namespace arolariu.Backend.Domain.Invoices.Brokers.DocumentIntelligenceBroker;

using System;

using arolariu.Backend.Common.DDD.ValueObjects;

/// <summary>
/// Represents the provider-neutral payment-information section extracted from a receipt scan.
/// </summary>
/// <param name="TransactionDate">The extracted transaction-date field.</param>
/// <param name="Currency">The extracted currency field.</param>
/// <param name="TotalAmount">The extracted total-amount field.</param>
/// <param name="TotalTaxAmount">The extracted total-tax field.</param>
/// <param name="SubtotalAmount">The extracted subtotal field.</param>
/// <param name="TipAmount">The extracted tip field.</param>
public sealed record ReceiptPaymentDocument(
  DocumentValue<DateTimeOffset?> TransactionDate,
  DocumentValue<Currency?> Currency,
  DocumentValue<decimal?> TotalAmount,
  DocumentValue<decimal?> TotalTaxAmount,
  DocumentValue<decimal?> SubtotalAmount,
  DocumentValue<decimal?> TipAmount)
{
  /// <summary>
  /// Returns a copy of the current payment section stamped with the supplied source scan index.
  /// </summary>
  /// <param name="sourceScanIndex">The zero-based input scan index.</param>
  /// <returns>A stamped copy of the current payment section.</returns>
  public ReceiptPaymentDocument WithSourceScanIndex(int sourceScanIndex) =>
    new(
      TransactionDate.WithSourceScanIndex(sourceScanIndex),
      Currency.WithSourceScanIndex(sourceScanIndex),
      TotalAmount.WithSourceScanIndex(sourceScanIndex),
      TotalTaxAmount.WithSourceScanIndex(sourceScanIndex),
      SubtotalAmount.WithSourceScanIndex(sourceScanIndex),
      TipAmount.WithSourceScanIndex(sourceScanIndex));
}
