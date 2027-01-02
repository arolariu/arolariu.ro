namespace AppHost.LocalDevelopment.Reset;

using AppHost.Applications;
using AppHost.Infrastructure;

/// <summary>Contains only captured native resources, never arbitrary configuration-selected targets.</summary>
internal sealed record LocalDataResetResources(
  LocalInfrastructure Infrastructure,
  LocalResources Helpers,
  LocalApplicationResources Applications,
  LocalDataResetVolumeNames Volumes);
