namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Configuration.Exp;

/// <summary>An <see cref="IExpConfigClient"/> whose answers the test sets directly.</summary>
internal sealed class FakeExpClient : IExpConfigClient
{
  internal ExpDocument RunTime { get; set; } = ExpTestData.Document(ExpTestData.RunTimeValues());

  internal ExpDocument BuildTime { get; set; } = ExpTestData.Document(ExpTestData.BuildTimeValues());

  internal bool PingResult { get; set; } = true;

  internal Exception? PingThrow { get; set; }

  internal Exception? Throw { get; set; }

  public Task<ExpDocument> GetRunTimeAsync(string label, CancellationToken ct) =>
    Throw is null ? Task.FromResult(RunTime) : Task.FromException<ExpDocument>(Throw);

  public Task<ExpDocument> GetBuildTimeAsync(string label, CancellationToken ct) => Task.FromResult(BuildTime);

  public Task<bool> PingAsync(CancellationToken ct) =>
    PingThrow is null ? Task.FromResult(PingResult) : Task.FromException<bool>(PingThrow);
}
