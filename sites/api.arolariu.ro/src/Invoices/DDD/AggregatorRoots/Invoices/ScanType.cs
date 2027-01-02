namespace arolariu.Backend.Domain.Invoices.DDD.AggregatorRoots.Invoices;

/// <summary>
/// The scan type enum represents the type of scan.
/// </summary>
public enum ScanType
{
  /// <summary>
  /// JPEG image using the JPG file extension. Stable transport value: <c>0</c>.
  /// </summary>
  JPG = 0,

  /// <summary>
  /// JPEG image. Stable transport value: <c>1</c>.
  /// </summary>
  JPEG = 1,

  /// <summary>
  /// PNG image. Stable transport value: <c>2</c>.
  /// </summary>
  PNG = 2,

  /// <summary>
  /// PDF document. Stable transport value: <c>3</c>.
  /// </summary>
  PDF = 3,

  /// <summary>
  /// Unclassified format. Stable transport value: <c>4</c>.
  /// This is not a supported Document Intelligence input type.
  /// </summary>
  OTHER = 4,

  /// <summary>
  /// Unknown format. Stable transport value: <c>5</c>.
  /// This is not a supported Document Intelligence input type.
  /// </summary>
  UNKNOWN = 5,

  /// <summary>
  /// BMP image. Stable transport value: <c>6</c>.
  /// </summary>
  BMP = 6,

  /// <summary>
  /// TIFF image. Stable transport value: <c>7</c>.
  /// </summary>
  TIFF = 7,

  /// <summary>
  /// HEIF image. Stable transport value: <c>8</c>.
  /// </summary>
  HEIF = 8,
}
