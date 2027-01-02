namespace arolariu.Backend.Domain.Tests.Invoices.Helpers;

using arolariu.Backend.Common.Options;

/// <summary>
/// Provides fixed application options to document-analysis unit tests.
/// </summary>
internal sealed class InvoiceScanTestOptionsManager(ApplicationOptions options) : IOptionsManager
{
  /// <inheritdoc/>
  public ApplicationOptions GetApplicationOptions() => options;
}
