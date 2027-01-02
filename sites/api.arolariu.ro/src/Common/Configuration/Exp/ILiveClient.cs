namespace arolariu.Backend.Common.Configuration.Exp;

using System;

/// <summary>
/// Supplies the SDK client that matches the configuration exp currently serves.
/// </summary>
/// <typeparam name="T">The SDK client type, for example a Cosmos or Azure OpenAI client.</typeparam>
/// <remarks>
/// Resolve this instead of the client itself wherever the client would otherwise be captured for the life of the process.
/// Read <see cref="Current"/> once per short unit of work, for example a request, and keep that reference for the unit; the
/// next unit then gets a rebuilt client if exp changed the values the client was built from. A replaced client stays usable
/// for a grace period that covers the longest request. A unit of work that can run longer, such as a queue job that
/// renews its message for as long as it takes, must <see cref="Acquire"/> a lease instead and dispose it when the unit ends.
/// </remarks>
public interface ILiveClient<out T>
  where T : class
{
  /// <summary>Gets the client built from the configuration exp currently serves.</summary>
  /// <exception cref="InvalidOperationException">Thrown when no client could be built and none was built before.</exception>
  T Current { get; }

  /// <summary>
  /// Gets the current client and keeps it alive until the lease is disposed, however long that takes.
  /// </summary>
  /// <returns>A lease over the client; dispose it when the unit of work that uses the client ends.</returns>
  /// <exception cref="InvalidOperationException">Thrown when no client could be built and none was built before.</exception>
  IClientLease<T> Acquire();
}
