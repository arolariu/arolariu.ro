namespace AppHost.Repository;

/// <summary>Describes host-owned repository paths without depending on the caller's directory.</summary>
internal sealed record RepositoryLayout(
  string RootDirectory,
  string ExpDirectory,
  string SourceConfigPath,
  string ExampleConfigPath,
  string WebsiteDirectory,
  string CvDirectory,
  string DocsDirectory,
  string StatusDirectory)
{
  internal static RepositoryLayout Resolve(string appHostDirectory)
  {
    ArgumentException.ThrowIfNullOrWhiteSpace(appHostDirectory);
    string root = Path.GetFullPath(Path.Combine(appHostDirectory, "..", "..", ".."));
    string sites = Path.Combine(root, "sites");
    string exp = Path.Combine(sites, "exp.arolariu.ro");
    return new(root, exp,
      Path.Combine(exp, "config.local.json"),
      Path.Combine(exp, "config.local.example.json"),
      Path.Combine(sites, "arolariu.ro"),
      Path.Combine(sites, "cv.arolariu.ro"),
      Path.Combine(sites, "docs.arolariu.ro"),
      Path.Combine(sites, "status.arolariu.ro"));
  }

  /// <summary>Fails with the remedy when the developer-owned seed file that exp reads at startup is missing.</summary>
  internal static void RequireSeedFile(RepositoryLayout layout)
  {
    ArgumentNullException.ThrowIfNull(layout);
    if (!File.Exists(layout.SourceConfigPath))
    {
      throw new InvalidOperationException(
        $"exp seed file not found at {layout.SourceConfigPath}. Copy {layout.ExampleConfigPath} to "
        + "config.local.json in sites/exp.arolariu.ro and fill in the values.");
    }
  }
}
