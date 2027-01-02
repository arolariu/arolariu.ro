namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Collections.Generic;

using Microsoft.Extensions.Logging;

/// <summary>An <see cref="ILogger{TCategoryName}"/> that keeps every formatted message for assertions.</summary>
/// <typeparam name="T">The category type.</typeparam>
internal sealed class ListLogger<T> : ILogger<T>
{
  internal List<string> Messages { get; } = [];

  public IDisposable? BeginScope<TState>(TState state)
    where TState : notnull => null;

  public bool IsEnabled(LogLevel logLevel) => true;

  public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
  {
    ArgumentNullException.ThrowIfNull(formatter);
    Messages.Add(formatter(state, exception));
  }
}
