namespace arolariu.Backend.Domain.Invoices.Brokers.DocumentIntelligenceBroker;

using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;

/// <summary>
/// Represents the provider-neutral structured output returned by receipt-document OCR analysis.
/// </summary>
/// <remarks>
/// <para>
/// This contract deliberately avoids invoice, merchant, and product aggregate types so broker output
/// remains portable across providers and future pipeline stages.
/// </para>
/// <para>
/// Confidence and source-scan provenance are preserved transiently on every extracted field via
/// <see cref="DocumentValue{TValue}"/>.
/// </para>
/// </remarks>
public sealed record DocumentIntelligenceRecord
{
  /// <summary>
  /// Initializes a new instance of the <see cref="DocumentIntelligenceRecord"/> record.
  /// </summary>
  /// <param name="merchant">The merchant section extracted from the scan.</param>
  /// <param name="products">The extracted product lines.</param>
  /// <param name="payment">The extracted payment-information section.</param>
  /// <param name="receiptType">The extracted receipt-type field.</param>
  /// <param name="countryRegion">The extracted country or region field.</param>
  /// <param name="taxDetails">The extracted tax lines.</param>
  /// <param name="payments">The extracted payment lines.</param>
  public DocumentIntelligenceRecord(
    ReceiptMerchantDocument merchant,
    IReadOnlyList<ReceiptProductDocument> products,
    ReceiptPaymentDocument payment,
    DocumentValue<string> receiptType,
    DocumentValue<string> countryRegion,
    IReadOnlyList<ReceiptTaxDocument> taxDetails,
    IReadOnlyList<ReceiptPaymentLineDocument> payments)
  {
    ArgumentNullException.ThrowIfNull(merchant);
    ArgumentNullException.ThrowIfNull(payment);
    ArgumentNullException.ThrowIfNull(receiptType);
    ArgumentNullException.ThrowIfNull(countryRegion);

    Merchant = merchant;
    Products = Snapshot(products, nameof(products));
    Payment = payment;
    ReceiptType = receiptType;
    CountryRegion = countryRegion;
    TaxDetails = Snapshot(taxDetails, nameof(taxDetails));
    Payments = Snapshot(payments, nameof(payments));
  }

  /// <summary>
  /// Gets the merchant section extracted from the scan.
  /// </summary>
  public ReceiptMerchantDocument Merchant { get; }

  /// <summary>
  /// Gets the extracted product lines.
  /// </summary>
  public IReadOnlyList<ReceiptProductDocument> Products { get; }

  /// <summary>
  /// Gets the extracted payment-information section.
  /// </summary>
  public ReceiptPaymentDocument Payment { get; }

  /// <summary>
  /// Gets the extracted receipt-type field.
  /// </summary>
  public DocumentValue<string> ReceiptType { get; }

  /// <summary>
  /// Gets the extracted country or region field.
  /// </summary>
  public DocumentValue<string> CountryRegion { get; }

  /// <summary>
  /// Gets the extracted tax lines.
  /// </summary>
  public IReadOnlyList<ReceiptTaxDocument> TaxDetails { get; }

  /// <summary>
  /// Gets the extracted payment lines.
  /// </summary>
  public IReadOnlyList<ReceiptPaymentLineDocument> Payments { get; }

  /// <summary>
  /// Returns a copy of the document whose field provenance points to the supplied source scan index.
  /// </summary>
  /// <param name="sourceScanIndex">The zero-based input scan index.</param>
  /// <returns>A stamped copy of the current receipt document.</returns>
  /// <exception cref="ArgumentOutOfRangeException">
  /// Thrown when <paramref name="sourceScanIndex"/> is less than zero.
  /// </exception>
  public DocumentIntelligenceRecord WithSourceScanIndex(int sourceScanIndex)
  {
    ValidateSourceScanIndex(sourceScanIndex);

    var stampedProducts = new ReceiptProductDocument[Products.Count];

    for (int index = 0; index < Products.Count; index++)
    {
      stampedProducts[index] = Products[index].WithSourceScanIndex(sourceScanIndex);
    }

    var stampedTaxes = new ReceiptTaxDocument[TaxDetails.Count];

    for (int index = 0; index < TaxDetails.Count; index++)
    {
      stampedTaxes[index] = TaxDetails[index].WithSourceScanIndex(sourceScanIndex);
    }

    var stampedPayments = new ReceiptPaymentLineDocument[Payments.Count];

    for (int index = 0; index < Payments.Count; index++)
    {
      stampedPayments[index] = Payments[index].WithSourceScanIndex(sourceScanIndex);
    }

    return new DocumentIntelligenceRecord(
      merchant: Merchant.WithSourceScanIndex(sourceScanIndex),
      products: stampedProducts,
      payment: Payment.WithSourceScanIndex(sourceScanIndex),
      receiptType: ReceiptType.WithSourceScanIndex(sourceScanIndex),
      countryRegion: CountryRegion.WithSourceScanIndex(sourceScanIndex),
      taxDetails: stampedTaxes,
      payments: stampedPayments);
  }

  private static ReadOnlyCollection<TItem> Snapshot<TItem>(IReadOnlyList<TItem> items, string parameterName)
  {
    ArgumentNullException.ThrowIfNull(items);

    var snapshot = new TItem[items.Count];

    for (int index = 0; index < items.Count; index++)
    {
      TItem item = items[index];

      if (item is null)
      {
        throw new ArgumentException("Collection items must not be null.", parameterName);
      }

      snapshot[index] = item;
    }

    return new ReadOnlyCollection<TItem>(snapshot);
  }

  private static void ValidateSourceScanIndex(int sourceScanIndex)
  {
    if (sourceScanIndex < 0)
    {
      throw new ArgumentOutOfRangeException(
        nameof(sourceScanIndex),
        sourceScanIndex,
        "Source scan index must be greater than or equal to zero.");
    }
  }
}
