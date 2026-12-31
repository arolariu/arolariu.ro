namespace arolariu.Backend.Domain.Invoices.DDD.AggregatorRoots.Invoices;

using System;
using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;
using System.Text.Json.Serialization;

using arolariu.Backend.Common.DDD.Contracts;
using arolariu.Backend.Domain.Invoices.DDD.ValueObjects;
using arolariu.Backend.Domain.Invoices.DDD.ValueObjects.Categories;
using arolariu.Backend.Domain.Invoices.DDD.ValueObjects.Products;
using arolariu.Backend.Domain.Invoices.DDD.ValueObjects.Recipes;
using arolariu.Backend.Domain.Invoices.Serialization;

/// <summary>
/// Represents the invoice aggregate root controlling line items, merchant linkage, payment details, scan data, AI enrichment artifacts (recipes, classification)
/// and arbitrary extensible metadata within the bounded invoices context.
/// </summary>
/// <remarks>
/// <para>This aggregate encapsulates the canonical mutable state of an invoice. Identity (<c>id</c>) is immutable (Version 7 GUID) and is never reassigned.</para>
/// <para>Collections (<c>Items</c>, <c>PossibleRecipes</c>, <c>SharedWith</c>) preserve insertion order and allow duplicates. There is currently
/// no de-duplication of collections. Updates replace the whole document without a revision check, so the last write wins.</para>
/// <para><b>Soft Delete Lifecycle:</b> When soft-deleted at the storage layer, the invoice and each contained product are marked; queries exclude
/// soft-deleted entities unless explicitly overridden. See service layer deletion logic for cascade behavior.</para>
/// <para><b>Sentinel Defaults:</b> <c>Guid.Empty</c> for <c>UserIdentifier</c> and <c>MerchantReference</c>, and <see langword="null"/> for
/// <c>Category</c> indicate an unenriched or unlinked state. These SHOULD be replaced by upstream analysis / user input flows prior to final
/// analytical usage.</para>
/// <para><b>Thread-safety:</b> Not thread-safe. Do not share instances across threads without external synchronization.</para>
/// </remarks>
public sealed class Invoice : NamedEntity<Guid>
{
  /// <inheritdoc/>
  [JsonPropertyName("id")]
  [JsonPropertyOrder(0)]
  public override required Guid id { get; init; } = Guid.CreateVersion7();

  /// <summary>
  /// The invoice 1:1 user relationship (owner).
  /// </summary>
  [JsonPropertyOrder(3)]
  public required Guid UserIdentifier { get; set; } = Guid.Empty;

  /// <summary>
  /// The list of users that have access to this invoice.
  /// </summary>
  [JsonPropertyOrder(4)]
  public ICollection<Guid> SharedWith { get; init; } = [];

  /// <summary>The selected invoice category, or null if uncategorized.</summary>
  [JsonPropertyOrder(5)]
  [Newtonsoft.Json.JsonConverter(typeof(StrictStoredCategoryConverter<InvoiceCategory>))]
  public InvoiceCategory? Category { get; set; }

  /// <summary>
  /// The invoice scan value object.
  /// </summary>
  [JsonPropertyOrder(6)]
  public ICollection<InvoiceScan> Scans { get; init; } = [];

  /// <summary>
  /// Payment information (currency, total amount, total tax).
  /// </summary>
  [JsonPropertyOrder(7)]
  public PaymentInformation PaymentInformation { get; set; } = new PaymentInformation();

  /// <summary>
  /// The invoice's possible merchant relationship.
  /// </summary>
  [JsonPropertyOrder(8)]
  public Guid MerchantReference { get; set; } = Guid.Empty;

  /// <summary>
  /// The invoice 1:*? - item relationship.
  /// </summary>
  [JsonPropertyOrder(9)]
  [SuppressMessage("Usage", "CA2227:Collection properties should be read only", Justification = "Set is only exposed for tests.")]
  public ICollection<Product> Items { get; set; } = [];

  /// <summary>
  /// Structured recipe suggestions produced by the analysis pipeline for this invoice.
  /// </summary>
  /// <remarks>
  /// <para>A successful recipe capability replaces this collection wholesale, including with an empty collection.
  /// A failed capability leaves the previously persisted suggestions untouched.</para>
  /// </remarks>
  [JsonPropertyOrder(10)]
  [SuppressMessage("Usage", "CA2227:Collection properties should be read only", Justification = "Set is only exposed for tests.")]
  public ICollection<RecipeSuggestion> PossibleRecipes { get; set; } = [];

  /// <summary>
  /// The invoice additional metadata.
  /// This metadata is used to store additional information about the invoice.
  /// Metadata is used to generate the invoice statistics.
  /// </summary>
  [JsonPropertyOrder(11)]
  [SuppressMessage("Usage", "CA2227:Collection properties should be read only", Justification = "Set is only exposed for tests.")]
  public IDictionary<string, object> AdditionalMetadata { get; set; } = new Dictionary<string, object>();

  /// <summary>Receipt type as classified by Document Intelligence (e.g., "Itemized", "Meal", "Gas", "Parking", "Hotel").</summary>
  /// <remarks><para>Extracted from the <c>ReceiptType</c> field of the prebuilt-receipt model. Empty when not determined.</para></remarks>
  [JsonPropertyOrder(12)]
  public string ReceiptType { get; set; } = string.Empty;

  /// <summary>Country or region where the receipt was issued (ISO code).</summary>
  /// <remarks><para>Extracted from the <c>CountryRegion</c> field of the prebuilt-receipt model.</para></remarks>
  [JsonPropertyOrder(13)]
  public string CountryRegion { get; set; } = string.Empty;

  /// <summary>Structured tax breakdown extracted from the receipt.</summary>
  /// <remarks><para>Contains individual tax lines with amount, rate, net amount, and description.
  /// Supplements the flat <c>PaymentInformation.TotalTaxAmount</c> with granular detail.</para></remarks>
  [JsonPropertyOrder(14)]
  [SuppressMessage("Usage", "CA2227:Collection properties should be read only", Justification = "Set is only exposed for tests.")]
  public ICollection<TaxDetail> TaxDetails { get; set; } = [];

  /// <summary>Payment methods and amounts used to settle the transaction.</summary>
  /// <remarks><para>Supports multiple payment methods per receipt (e.g., split payment with cash + card).
  /// Supplements the <c>PaymentInformation.PaymentType</c> with granular per-method amounts.</para></remarks>
  [JsonPropertyOrder(15)]
  [SuppressMessage("Usage", "CA2227:Collection properties should be read only", Justification = "Set is only exposed for tests.")]
  public ICollection<PaymentDetail> Payments { get; set; } = [];


  /// <summary>
  /// Performs an update operation on the current object or its state.
  /// </summary>
  public void PerformUpdate(Guid updatedById)
  {
    this.LastUpdatedBy = updatedById;
    this.LastUpdatedAt = DateTimeOffset.Now;
    this.NumberOfUpdates++;
  }
}
