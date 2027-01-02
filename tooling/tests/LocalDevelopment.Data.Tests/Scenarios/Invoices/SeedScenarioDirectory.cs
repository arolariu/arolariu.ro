namespace LocalDevelopment.Data.Tests.Scenarios.Invoices;

using System.Text.Json.Nodes;
using global::LocalDevelopment.Data.Scenarios.Invoices;
using Microsoft.VisualStudio.TestTools.UnitTesting;

internal sealed class SeedScenarioDirectory : IDisposable
{
  internal string Path { get; } = System.IO.Path.Combine(System.IO.Path.GetTempPath(), $"arolariu-seed-bundle-{Guid.NewGuid():N}");

  internal SeedScenarioDirectory()
  {
    Directory.CreateDirectory(Path);
    foreach (string owner in new[] { "alice", "bob", "charlie", "dmitryi" })
    {
      File.Copy(System.IO.Path.Combine(AppContext.BaseDirectory, "SeedData", $"{owner}.json"),
        System.IO.Path.Combine(Path, $"{owner}.json"));
    }
  }

  internal void Remove(string owner) => File.Delete(System.IO.Path.Combine(Path, $"{owner}.json"));

  internal void Mutate(string owner, Action<JsonObject> change)
  {
    string file = System.IO.Path.Combine(Path, $"{owner}.json");
    JsonObject part = JsonNode.Parse(File.ReadAllText(file))?.AsObject() ?? throw new InvalidDataException();
    change(part);
    File.WriteAllText(file, part.ToJsonString());
  }

  internal static JsonObject FirstInvoice(JsonObject part) =>
    part["invoices"]?.AsArray()[0]?.AsObject() ?? throw new InvalidDataException();

  public void Dispose() => Directory.Delete(Path, recursive: true);
}
