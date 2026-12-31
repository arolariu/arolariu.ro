namespace AppHost.Tests.Repository;

using global::AppHost.Repository;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies paths are anchored to the host rather than the caller.</summary>
[TestClass]
public sealed class RepositoryLayoutTests
{
  /// <summary>Verifies absolute repository and service paths.</summary>
  [TestMethod]
  public void Resolve_HostRoot_ProducesAbsoluteRepositoryPaths()
  {
    string root = Path.Combine(Path.GetTempPath(), "repository-layout-test");
    RepositoryLayout layout = RepositoryLayout.Resolve(Path.Combine(root, "tooling", "src", "AppHost"));

    Assert.AreEqual(root, layout.RootDirectory);
    Assert.AreEqual(Path.Combine(root, "sites", "exp.arolariu.ro"), layout.ExpDirectory);
    Assert.AreEqual(Path.Combine(layout.ExpDirectory, "config.local.json"), layout.SourceConfigPath);
    Assert.AreEqual(Path.Combine(layout.ExpDirectory, "config.local.example.json"), layout.ExampleConfigPath);
    Assert.AreEqual(Path.Combine(root, "sites", "arolariu.ro"), layout.WebsiteDirectory);
    Assert.AreEqual(Path.Combine(root, "sites", "cv.arolariu.ro"), layout.CvDirectory);
    Assert.AreEqual(Path.Combine(root, "sites", "docs.arolariu.ro"), layout.DocsDirectory);
    Assert.AreEqual(Path.Combine(root, "sites", "status.arolariu.ro"), layout.StatusDirectory);
  }

  /// <summary>Verifies an absent host location fails explicitly.</summary>
  [TestMethod]
  public void Resolve_EmptyHostPath_ThrowsArgumentException() =>
    Assert.ThrowsExactly<ArgumentException>(() => RepositoryLayout.Resolve(""));

  /// <summary>Verifies a missing seed file fails with the remedy instead of starting exp with no configuration.</summary>
  [TestMethod]
  public void RequireSeedFile_WhenMissing_NamesTheExampleFile()
  {
    string root = Path.Combine(Path.GetTempPath(), $"repository-layout-{Guid.NewGuid():N}");
    RepositoryLayout layout = RepositoryLayout.Resolve(Path.Combine(root, "tooling", "src", "AppHost"));

    InvalidOperationException exception = Assert.ThrowsExactly<InvalidOperationException>(
      () => RepositoryLayout.RequireSeedFile(layout));

    StringAssert.Contains(exception.Message, "config.local.example.json");
    StringAssert.Contains(exception.Message, "config.local.json");
  }

  /// <summary>Verifies an existing seed file passes without being read or modified.</summary>
  [TestMethod]
  public void RequireSeedFile_WhenPresent_ReturnsNormally()
  {
    DirectoryInfo root = Directory.CreateTempSubdirectory("repository-layout-");
    try
    {
      RepositoryLayout layout = RepositoryLayout.Resolve(Path.Combine(root.FullName, "tooling", "src", "AppHost"));
      Directory.CreateDirectory(layout.ExpDirectory);
      File.WriteAllText(layout.SourceConfigPath, "sentinel");

      RepositoryLayout.RequireSeedFile(layout);

      Assert.AreEqual("sentinel", File.ReadAllText(layout.SourceConfigPath));
    }
    finally { root.Delete(recursive: true); }
  }
}
