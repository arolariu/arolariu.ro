namespace arolariu.Backend.Core.Domain.General.Services.Swagger;

using System;

/// <summary>
/// Describes whether the local Swagger persona bridge is enabled.
/// </summary>
/// <param name="Enabled">Whether the persona selector may be served.</param>
/// <param name="IdentityEndpoint">The loopback identity endpoint when enabled.</param>
internal sealed record LocalDevelopmentSwaggerOptions(
  bool Enabled,
  Uri? IdentityEndpoint)
{
  internal static LocalDevelopmentSwaggerOptions Disabled { get; } =
    new(false, IdentityEndpoint: null);
}
