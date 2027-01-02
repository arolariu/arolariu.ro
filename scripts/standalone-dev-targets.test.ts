import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {describe, expect, it} from "vitest";

interface NxDevProject {
  readonly targets: {readonly dev: {readonly options: {readonly command: string; readonly env?: Readonly<Record<string, string>>}}};
}

interface LaunchSettings {
  readonly profiles: {readonly Development: {readonly environmentVariables: Readonly<Record<string, string>>}};
}

const readJson = <T>(...segments: readonly string[]): T => JSON.parse(readFileSync(resolve(...segments), "utf8")) as T;

describe("standalone exp and API development targets", () => {
  const expCommand = readJson<NxDevProject>("sites", "exp.arolariu.ro", "project.json").targets.dev.options.command;
  const expHost = /--host (\S+)/u.exec(expCommand)?.[1];
  const expPort = /--port (\d+)/u.exec(expCommand)?.[1];

  // exp binds one address. A .NET client that resolves "localhost" tries ::1 first and waits about two seconds on the
  // refused connect, so the API must name the literal address exp listens on.
  it.each([
    ["the Nx dev target", readJson<NxDevProject>("sites", "api.arolariu.ro", "project.json").targets.dev.options.env?.["EXP_PROXY_URL"]],
    [
      "the Development launch profile",
      readJson<LaunchSettings>("sites", "api.arolariu.ro", "src", "Core", "Properties", "launchSettings.json").profiles.Development
        .environmentVariables["EXP_PROXY_URL"],
    ],
  ])("points the standalone API at the exact address standalone exp binds in %s", (_source, expProxyUrl) => {
    expect(expHost).toBe("127.0.0.1");
    expect(expProxyUrl).toBe(`http://${expHost}:${expPort}`);
  });
});
