/**
 * @fileoverview Engine-aware local image build/run program.
 * @module scripts/container-runtime/image
 *
 * @remarks
 * {@link runImage} resolves the container engine, runs the shared preflight, and builds or runs
 * the image through the Effect `Process` service with tee output, so tests script every process
 * instead of spawning Docker or Podman. Frontend builds prepare website attribution.
 * invocation did), after preflight and before the build. Cancellation is fiber interruption.
 */

import {join} from "node:path";
import {parseEnv} from "node:util";

import {Effect, FileSystem, type PlatformError} from "effect";

import {defaultExpLabel, fetchWebsiteBuildEnvironmentWithRetry} from "../commands/exp/env.ts";
import {generateArtifacts} from "../commands/generate/artifacts.ts";
import type {ArtifactGenerationFailed} from "../commands/generate/errors.ts";
import {silently} from "../commands/generate/index.ts";
import {resolveRepositoryPaths, type RepositoryRootNotFound} from "../common/repository-paths.ts";
import {Environment} from "../platform/Environment.ts";
import type {PlatformServices} from "../platform/layers.ts";
import type {ProcessError} from "../platform/Process.ts";
import {runEchoedRuntimeCommand, type ContainerRuntimeAdapter, type RuntimeCommand} from "./adapters.ts";
import {prepareContainerEngine} from "./preflight.ts";
import {ContainerRuntimeError, type ImageInput, type ImageResult, type ImageTarget} from "./types.ts";

/** Options for building a local image with the selected engine. */
export interface ImageBuildOptions {
  readonly dockerfile: string;
  readonly tag: string;
  readonly context: string;
  readonly buildArgs: Readonly<Record<string, string>>;
  readonly secrets?: readonly {readonly id: string; readonly source: string}[];
}

/** Options for running a local image with the selected engine. */
export interface ImageRunOptions {
  readonly tag: string;
  readonly ports: readonly string[];
  readonly environment: Readonly<Record<string, string>>;
  readonly environmentNames?: readonly string[];
  readonly mounts?: readonly string[];
}

const dockerfilesByTarget: Readonly<Record<ImageTarget, string>> = {
  frontend: "infra/containers/Dockerfile.frontend",
  backend: "infra/containers/Dockerfile.backend",
  cv: "infra/containers/Dockerfile.cv",
  exp: "infra/containers/Dockerfile.exp",
};

const portsByTarget: Readonly<Record<ImageTarget, readonly string[]>> = {
  frontend: ["3000:3000"],
  backend: ["5000:8080"],
  cv: ["4173:3000"],
  exp: ["127.0.0.1:5002:8080"],
};

const feedConfigsByTarget: Readonly<Record<ImageTarget, readonly [string, string]>> = {
  frontend: ["npm_config", "AROLARIU_CONTAINER_NPM_CONFIG"],
  backend: ["nuget_config", "AROLARIU_CONTAINER_NUGET_CONFIG"],
  cv: ["npm_config", "AROLARIU_CONTAINER_NPM_CONFIG"],
  exp: ["pip_config", "AROLARIU_CONTAINER_PIP_CONFIG"],
};

/**
 * Connection string for the local App Configuration emulator published on the host at port 8483.
 *
 * @remarks
 * The emulator only listens on loopback and its credential is a committed, non-secret local value, so
 * it is safe to keep in source. Rancher Desktop resolves `host.docker.internal` to the host; Podman documents it as a
 * compatibility alias of `host.containers.internal`. This command does not probe the alias, so a run that cannot reach the
 * emulator fails on the exp fetch rather than silently falling back.
 */
const LOCAL_CONFIG_EMULATOR_CONNECTION_STRING =
  "Endpoint=http://host.docker.internal:8483;Id=arolariu-local;Secret=bG9jYWwtYXBwY29uZmlnLWVtdWxhdG9yLXNlY3JldC0wMDAx";

/**
 * Builds an engine-owned image build command.
 *
 * @param adapter - Selected runtime adapter.
 * @param options - Image build options.
 * @returns Runtime command for building the image.
 */
export function buildImageBuildCommand(adapter: ContainerRuntimeAdapter, options: ImageBuildOptions): RuntimeCommand {
  const buildArgs = Object.entries(options.buildArgs).flatMap(([name, value]) => ["--build-arg", `${name}=${value}`]);
  const format = adapter.engine === "podman" ? ["--format", "docker"] : [];
  const secrets = (options.secrets ?? []).flatMap(({id, source}) => ["--secret", `id=${id},src=${source}`]);
  return adapter.build(["-f", options.dockerfile, "-t", options.tag, ...buildArgs, ...secrets, ...format, options.context]);
}

/**
 * Builds an engine-owned image run command.
 *
 * @param adapter - Selected runtime adapter.
 * @param options - Image run options.
 * @returns Runtime command for running the image.
 */
export function buildImageRunCommand(adapter: ContainerRuntimeAdapter, options: ImageRunOptions): RuntimeCommand {
  const ports = options.ports.flatMap((port) => ["-p", port]);
  const environmentNames = (options.environmentNames ?? []).flatMap((name) => ["-e", name]);
  const mounts = (options.mounts ?? []).flatMap((mount) => ["--mount", mount]);
  const environment = Object.entries(options.environment).flatMap(([name, value]) => ["-e", `${name}=${value}`]);
  return adapter.run(["--rm", ...ports, ...environmentNames, ...mounts, ...environment, options.tag]);
}

/**
 * Builds or runs a local image with the resolved local container engine.
 *
 * @remarks
 * Preflight runs first. Frontend builds then prepare licenses and read their public build values
 * (`SITE_*`, the Clerk publishable key) from exp at `EXP_PROXY_URL`, which become build arguments; no
 * dotenv file or build secret is read. A failed prerequisite stops before the engine CLI runs.
 * Frontend runs parse `.env` and deliver values through the child environment by variable name;
 * exp runs mount its `config.local.json` seed read-only and point at the local App Configuration
 * emulator on the host (start it with `npm run dev:config-store`). Missing runtime files fail before image startup. The command is echoed as `$ <command>`
 * and runs with tee output; only runtime file paths, not their contents, reach that echo.
 *
 * @param input - Typed command input.
 * @returns The engine, action, and target this invocation ran with, failing with
 * {@link ContainerRuntimeError} when the engine cannot be resolved or preflight fails, with
 * `RepositoryRootNotFound` outside a repository, with {@link ArtifactGenerationFailed} when the artifact
 * prerequisite fails, and with a {@link ProcessError} when the engine command fails.
 */
export const runImage: (
  input: Readonly<ImageInput>,
) => Effect.Effect<
  ImageResult,
  ContainerRuntimeError | RepositoryRootNotFound | ProcessError | ArtifactGenerationFailed | PlatformError.PlatformError,
  PlatformServices
> = Effect.fn("containers.image")(function* (input: Readonly<ImageInput>) {
  const adapter = yield* prepareContainerEngine(input, "image");
  const tag = `arolariu-${input.target}`;
  const paths = yield* resolveRepositoryPaths(import.meta.url);
  const fs = yield* FileSystem.FileSystem;

  if (input.action === "build") {
    if (input.target === "frontend") {
      yield* silently(generateArtifacts({verbose: false, root: paths.root}));
    }

    const buildArgs: Record<string, string> = {VERSION: "local"};
    const environment = yield* Environment;
    const secrets: {id: string; source: string}[] = [];
    const [id, variable] = feedConfigsByTarget[input.target];
    const source = environment.variables[variable];
    if (source !== undefined) {
      if (!(yield* fs.exists(source)) || (yield* fs.stat(source)).type !== "File") {
        return yield* new ContainerRuntimeError({message: `${variable} must select an existing build-only feed configuration file.`});
      }
      secrets.push({id, source});
    }
    if (input.target === "frontend") {
      // exp is the only source of the public build values; no dotenv file or secret mount is read.
      const label = defaultExpLabel(environment.variables);
      if (label === undefined) {
        return yield* new ContainerRuntimeError({message: "SITE_ENV must be DEVELOPMENT or PRODUCTION, or unset."});
      }
      const publicEnvironment = yield* fetchWebsiteBuildEnvironmentWithRetry(label).pipe(
        Effect.mapError(
          (error) => new ContainerRuntimeError({message: `Could not read the frontend build values from exp: ${error.message}`}),
        ),
      );
      Object.assign(buildArgs, publicEnvironment);
    }

    yield* runEchoedRuntimeCommand(
      buildImageBuildCommand(adapter, {
        dockerfile: dockerfilesByTarget[input.target],
        tag,
        context: ".",
        buildArgs,
        secrets,
      }),
    );
    return {engine: adapter.engine, action: "build", target: input.target};
  }

  const environmentNames: string[] = [];
  let privateEnvironment: Readonly<Record<string, string | undefined>> | undefined;
  const mounts: string[] = [];
  const environment: Record<string, string> = {INFRA: "local"};
  if (input.target === "frontend" || input.target === "exp") {
    const configPath = input.target === "frontend" ? paths.websiteEnvironment : join(paths.expRoot, "config.local.json");
    if (!(yield* fs.exists(configPath))) {
      return yield* new ContainerRuntimeError({message: `Required private runtime configuration is missing: ${configPath}`});
    }
    if ((yield* fs.stat(configPath)).type !== "File") {
      return yield* new ContainerRuntimeError({message: `Private runtime configuration must be a file: ${configPath}`});
    }
    if (input.target === "frontend") {
      const parsed = parseEnv(yield* fs.readFileString(configPath));
      privateEnvironment = parsed;
      environmentNames.push(...Object.keys(parsed));
    } else {
      mounts.push(`type=bind,source=${configPath},target=/app/config.local.json,readonly`);
      environment["EXP_APPCONFIG_CONNECTION_STRING"] = LOCAL_CONFIG_EMULATOR_CONNECTION_STRING;
      environment["EXP_SEED_FILE"] = "/app/config.local.json";
    }
  }
  yield* runEchoedRuntimeCommand(
    buildImageRunCommand(adapter, {tag, ports: portsByTarget[input.target], environment, environmentNames, mounts}),
    privateEnvironment === undefined ? {} : {env: privateEnvironment},
  );
  return {engine: adapter.engine, action: "run", target: input.target};
});
