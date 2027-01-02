namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Threading;

/// <summary>A disposable stand-in for an SDK client.</summary>
internal sealed class TestClient(string value, int serial) : IDisposable
{
  private int _disposed;

  internal string Value { get; } = value;

  internal int Serial { get; } = serial;

  internal bool IsDisposed => Volatile.Read(ref _disposed) == 1;

  public void Dispose() => Interlocked.Exchange(ref _disposed, 1);
}
