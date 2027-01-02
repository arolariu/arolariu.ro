namespace arolariu.Backend.Domain.Invoices.Services.Foundation.Analysis;

using arolariu.Backend.Domain.Invoices.DDD.Analysis.Enums;

internal readonly record struct GenerativeTelemetryMetadata(
  AnalysisCapability Capability, string SchemaVersion, string PromptVersion);
