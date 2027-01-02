namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;

/// <summary>A client whose Dispose can throw, with a message that must never reach a log.</summary>
/// <param name="throwsOnDispose">Whether disposing this client throws.</param>
internal sealed class ThrowingClient(bool throwsOnDispose) : IDisposable
{
  public void Dispose()
  {
    if (throwsOnDispose)
    {
      throw new InvalidOperationException("secret-in-the-message");
    }
  }
}
