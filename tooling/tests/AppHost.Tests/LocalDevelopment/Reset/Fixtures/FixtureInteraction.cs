namespace AppHost.Tests.LocalDevelopment.Reset.Fixtures;

using System.Data.Common;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;
using Aspire.Hosting;
using Aspire.Hosting.ApplicationModel;
using global::AppHost.Applications;
using global::AppHost.Infrastructure;
using global::AppHost.LocalDevelopment;
using global::AppHost.LocalDevelopment.Reset;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Represents only the external dashboard confirmation boundary for this isolated test host.</summary>
public class FixtureInteraction : DispatchProxy
{
  internal bool Approved { get; set; }
  internal int Prompts { get; private set; }

  /// <inheritdoc />
  protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
  {
    if (targetMethod?.Name == "get_IsAvailable") { return true; }
    if (targetMethod?.Name == nameof(IInteractionService.PromptConfirmationAsync))
    {
      Prompts++;
      return Task.FromResult(InteractionResult.Ok(Approved));
    }
    throw new NotSupportedException("The isolated reset fixture supports confirmation only.");
  }
}
