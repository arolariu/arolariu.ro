using AppHost;
using AppHost.Repository;

var builder = DistributedApplication.CreateBuilder(args);
RepositoryLayout layout = RepositoryLayout.Resolve(builder.AppHostDirectory);
string sqlPasswordValue = builder.Configuration["Parameters:sql-password"]
    ?? throw new InvalidOperationException("Parameters:sql-password is required.");

// exp seeds the emulator from this file; fail before any resource starts if it is missing.
RepositoryLayout.RequireSeedFile(layout);

LocalApplication.Compose(builder, layout, sqlPasswordValue);

builder.Build().Run();
