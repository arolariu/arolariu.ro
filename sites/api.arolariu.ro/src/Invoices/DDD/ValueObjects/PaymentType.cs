namespace arolariu.Backend.Domain.Invoices.DDD.ValueObjects;

/// <summary>
/// Enumerates supported payment settlement methods.
/// </summary>
/// <remarks>
/// <para><b>Extensibility:</b> Reserve numeric spacing (increments of 100) for future methods; sentinel <see cref="UNKNOWN"/> indicates unresolved extraction.</para>
/// <para><b>Analytics:</b> Drives spend channel distribution reporting and potential loyalty program inference.</para>
/// </remarks>
public enum PaymentType
{
  /// <summary>Sentinel; payment method not resolved from source.</summary>
  UNKNOWN = 0,

  /// <summary>Physical cash tender.</summary>
  CASH = 100,

  /// <summary>Payment card (credit / debit).</summary>
  CARD = 200,

  /// <summary>Bank (wire / ACH / SEPA-like) transfer.</summary>
  TRANSFER = 300,

  /// <summary>Mobile wallet / NFC application (e.g. device-based tokenized payment).</summary>
  MOBILEPAYMENT = 400,

  /// <summary>Voucher / coupon / prepaid certificate redemption.</summary>
  VOUCHER = 500,

  /// <summary>Fallback when no defined payment method applies.</summary>
  Other = 9999,
}
