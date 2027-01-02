namespace AppHost.LocalDevelopment.Reset;

/// <summary>Identifies the data volumes explicitly owned by one local reset scope.</summary>
internal sealed record LocalDataResetVolumeNames(string Cosmos, string Storage, string Sql, string AppConfiguration);
