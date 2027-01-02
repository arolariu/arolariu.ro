namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Collections.Generic;

/// <summary>One request as the stub handler saw it, copied before the message is disposed.</summary>
internal sealed record SeenRequest(Uri? Uri, IReadOnlyDictionary<string, string> Headers);
