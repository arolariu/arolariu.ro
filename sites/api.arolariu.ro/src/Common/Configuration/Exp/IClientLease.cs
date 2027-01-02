namespace arolariu.Backend.Common.Configuration.Exp;

using System;

/// <summary>A hold on one client that keeps a replaced client from being disposed while a long unit of work still uses it.</summary>
/// <typeparam name="T">The SDK client type.</typeparam>
public interface IClientLease<out T> : IDisposable
  where T : class
{
  /// <summary>Gets the leased client; it stays usable until the lease is disposed.</summary>
  T Client { get; }
}
