namespace arolariu.Backend.Domain.Invoices.DDD.AggregatorRoots.Invoices;

using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;

/// <summary>
/// The InvoiceScan DTO class represents the invoice scan data transfer object.
/// This object is used to transfer the invoice scan data from the client to the server.
/// </summary>
/// <param name="Type"></param>
/// <param name="Location"></param>
/// <param name="Metadata"></param>
[Serializable]
public readonly record struct InvoiceScan(
  [Required] ScanType Type,
  [Required] Uri Location,
  IDictionary<string, object>? Metadata)
{
  /// <summary>
  /// Static method to create a new instance of the InvoiceScan with default values.
  /// </summary>
  /// <returns></returns>
  public static InvoiceScan Default() => new InvoiceScan
  {
    Type = ScanType.UNKNOWN,
    Location = new Uri("https://arolariu.ro"),
    Metadata = new Dictionary<string, object>(),
  };

  /// <summary>
  /// Static method to determine if the scan is not new (i.e. has been set to something else than the default values).
  /// </summary>
  /// <param name="scan"></param>
  /// <returns></returns>
  public static bool NotDefault(InvoiceScan scan) =>
    scan.Type != ScanType.UNKNOWN && scan.Location != new Uri("https://arolariu.ro");

  /// <summary>
  /// Determines whether a scan type is accepted by the Azure Document Intelligence URI analysis pipeline.
  /// </summary>
  /// <remarks>
  /// The prebuilt receipt pipeline accepts JPEG/JPG, PNG, BMP, TIFF, HEIF, and PDF inputs. HEIC is deliberately
  /// absent because it is not an Azure Document Intelligence documented input format and must be converted before
  /// it reaches an invoice creation boundary.
  /// </remarks>
  /// <param name="scanType">The client-supplied scan type to assess.</param>
  /// <returns><see langword="true"/> for a supported Document Intelligence input type; otherwise, <see langword="false"/>.</returns>
  internal static bool IsSupportedByDocumentIntelligence(ScanType scanType) =>
    scanType is ScanType.JPG
      or ScanType.JPEG
      or ScanType.PNG
      or ScanType.PDF
      or ScanType.BMP
      or ScanType.TIFF
      or ScanType.HEIF;
}
