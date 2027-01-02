namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.IO;

/// <summary>Reads the wire-contract fixtures that the exp, API, and website test suites share.</summary>
internal static class ExpFixtures
{
  /// <summary>Returns the raw JSON of <c>docs/configuration/fixtures/{name}.json</c>, found by walking up from the test binaries.</summary>
  internal static string Read(string name)
  {
    var directory = new DirectoryInfo(AppContext.BaseDirectory);
    while (directory is not null)
    {
      var candidate = Path.Combine(directory.FullName, "docs", "configuration", "fixtures", $"{name}.json");
      if (File.Exists(candidate))
      {
        return File.ReadAllText(candidate);
      }

      directory = directory.Parent;
    }

    throw new FileNotFoundException($"Fixture '{name}' was not found above {AppContext.BaseDirectory}.");
  }
}
