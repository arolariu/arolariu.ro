/**
 * @fileoverview Fetches the public website build environment from the exp service.
 * @module scripts/commands/exp/env
 *
 * @remarks
 * exp is the only store of configuration. This helper reads exp's build-time document
 * (`GET /api/v1/build-time?for=website&label=<label>`) and keeps exactly four public values by
 * allow-list, so a private key exp might return never reaches a compiler, a build argument, or a
 * log. A missing, blank, or multi-line value fails naming the key; nothing partial is ever returned.
 * The exp base URL comes only from `EXP_PROXY_URL`; a bearer token is acquired only for the cloud
 * origin. This module writes no log lines, so a caller can pipe its output.
 */

import {Effect, Redacted} from "effect";
import {HttpClient, HttpClientRequest} from "effect/http";

import {Environment} from "../../platform/Environment.ts";
import {readBoundedText} from "../../platform/Http.ts";
import {Sink} from "../../platform/Output.ts";
import {ExpBuildConfigurationInvalid, ExpUnavailable} from "./errors.ts";
import {expIdentityHeaders, resolveLauncherIdentity} from "./identity.ts";

/** App Configuration label an exp document is read from. */
export type ExpLabel = "DEVELOPMENT" | "PRODUCTION";

/** Output formats of `exp env`. */
export type BuildEnvironmentFormat = "json" | "github-env" | "build-args";

/** The public values every website build needs, keyed by the variable name the build reads. */
export type WebsiteBuildEnvironment = Readonly<{
  SITE_ENV: string;
  SITE_NAME: string;
  SITE_URL: string;
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: string;
}>;

/** Cloud exp origin; the only one that requires a bearer token. */
const AZURE_EXP_ORIGIN = "https://exp.arolariu.ro";

/** Azure AD token scope for authenticating to the cloud exp service. */
const EXP_TOKEN_SCOPE = "api://950ac239-5c2c-4759-bd83-911e68f6a8c9/.default";

/** Upper bound of the exp build-time request, covering the request and the bounded body read. */
const EXP_REQUEST_TIMEOUT = "30 seconds";

/** Path and query of the website build-time document, without the label. */
const BUILD_TIME_PATH = "/api/v1/build-time?for=website";

/**
 * Parses a label given by a person or a variable.
 *
 * @param value - Raw label text, in any letter case.
 * @returns The label, or `undefined` when it is neither `DEVELOPMENT` nor `PRODUCTION`.
 */
export function parseExpLabel(value: string): ExpLabel | undefined {
  const normalized = value.trim().toUpperCase();
  return normalized === "DEVELOPMENT" || normalized === "PRODUCTION" ? normalized : undefined;
}

/**
 * Derives the label used when none is requested from `SITE_ENV`.
 *
 * @param variables - The invocation environment variables.
 * @returns `DEVELOPMENT` when `SITE_ENV` is unset or blank, the label it names otherwise, or `undefined` when it names
 * neither label: a mistyped environment must not silently build the development site.
 */
export function defaultExpLabel(variables: Readonly<Record<string, string | undefined>>): ExpLabel | undefined {
  const configured = variables["SITE_ENV"]?.trim() ?? "";
  return configured === "" ? "DEVELOPMENT" : parseExpLabel(configured);
}

/**
 * Renders a build environment for a consumer.
 *
 * @param environment - The public build environment.
 * @param format - `json` (pretty JSON), `github-env` (`NAME=value` lines for `$GITHUB_ENV`), or
 * `build-args` (`--build-arg NAME=value` lines). Both line formats are unquoted and line-oriented: a value may hold spaces,
 * so read one line at a time and never word-split the output; values never contain a line break (see {@link readPublicValue}).
 * @returns The rendered text, ending with a newline.
 */
export function formatBuildEnvironment(environment: WebsiteBuildEnvironment, format: BuildEnvironmentFormat): string {
  const entries = Object.entries(environment);
  switch (format) {
    case "json":
      return `${JSON.stringify(environment, null, 2)}\n`;
    case "github-env":
      return entries.map(([name, value]) => `${name}=${value}\n`).join("");
    case "build-args":
      return entries.map(([name, value]) => `--build-arg ${name}=${value}\n`).join("");
  }
}

/**
 * Reads one public value from an exp document.
 *
 * @param config - The exp `config` object.
 * @param key - The exp configuration key.
 * @returns The value, or `undefined` when it is not a non-blank single-line string.
 */
function readPublicValue(config: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const value = config[key];
  if (typeof value !== "string" || value.trim() === "") {
    return undefined;
  }
  // A line break or other control character could inject another assignment into `$GITHUB_ENV`.
  return [...value].some((character) => character.charCodeAt(0) < 0x20 || character.charCodeAt(0) === 0x7f) ? undefined : value;
}

/** The exp keys the website build-time document supplies; a failure body may name only these, so nothing else can reach the output. */
const BUILD_TIME_KEYS: ReadonlySet<string> = new Set(["Site:Environment", "Site:Name", "Site:Url", "Auth:Clerk:PublishableKey"]);

/** The required keys exp reports it could not resolve. */
type MissingRequiredKeys = Readonly<{
  /** The listed names that are build-time keys, once each in exp's order. */
  named: readonly string[];
  /** How many other distinct strings exp listed; their text is never kept. */
  unnamed: number;
}>;

/**
 * Reads the key names exp lists in its `missingRequiredKeys` failure body.
 *
 * @param body - The non-2xx response body.
 * @returns The listed build-time keys and a count of the other listed strings; nothing else from the body is kept.
 */
function missingRequiredKeys(body: string): MissingRequiredKeys {
  try {
    const payload: unknown = JSON.parse(body);
    const listed =
      typeof payload === "object" && payload !== null && "missingRequiredKeys" in payload ? payload.missingRequiredKeys : undefined;
    const distinct = Array.isArray(listed) ? new Set(listed.filter((key): key is string => typeof key === "string")) : new Set<string>();
    const named = [...distinct].filter((key) => BUILD_TIME_KEYS.has(key));
    return {named, unnamed: distinct.size - named.length};
  } catch {
    return {named: [], unnamed: 0};
  }
}

/**
 * Acquires an exp bearer token through `@azure/identity`, loaded lazily.
 *
 * @remarks
 * In CI (GitHub Actions) `azure/login` sets up `AzureCliCredential`; elsewhere
 * `DefaultAzureCredential` is used.
 *
 * @param isCI - Whether the command runs in CI.
 * @returns The redacted token, failing with {@link ExpUnavailable} when none can be acquired.
 */
function acquireBearerToken(isCI: boolean): Effect.Effect<Redacted.Redacted<string>, ExpUnavailable> {
  const unavailable = (error: unknown): ExpUnavailable =>
    new ExpUnavailable({message: `Could not acquire an exp access token: ${error instanceof Error ? error.message : String(error)}`});
  return Effect.gen(function* () {
    const identity = yield* Effect.tryPromise({try: () => import("@azure/identity"), catch: unavailable});
    const credential = isCI ? new identity.AzureCliCredential() : new identity.DefaultAzureCredential();
    const token = yield* Effect.tryPromise({try: () => credential.getToken(EXP_TOKEN_SCOPE), catch: unavailable});
    if (!token?.token) {
      return yield* unavailable("the credential returned an empty token");
    }
    return Redacted.make(token.token);
  });
}

/**
 * Resolves the exp base URL from `EXP_PROXY_URL`.
 *
 * @param variables - The invocation environment variables.
 * @returns The URL without a trailing slash, failing with {@link ExpUnavailable} when it is unset, invalid, not http(s), or carries
 * credentials, a query string, or a fragment: a request failure quotes the URL, and a secret in it would reach the logs.
 */
function resolveExpBaseUrl(variables: Readonly<Record<string, string | undefined>>): Effect.Effect<string, ExpUnavailable> {
  const configured = variables["EXP_PROXY_URL"]?.trim() ?? "";
  if (configured === "" || !URL.canParse(configured)) {
    return Effect.fail(
      new ExpUnavailable({
        message:
          "EXP_PROXY_URL must be set to a valid exp URL (http://localhost:5002 for local development, https://exp.arolariu.ro for cloud).",
      }),
    );
  }
  const {protocol, username, password, search, hash} = new URL(configured);
  if ((protocol !== "http:" && protocol !== "https:") || username !== "" || password !== "" || search !== "" || hash !== "") {
    return Effect.fail(
      new ExpUnavailable({message: "EXP_PROXY_URL must be an http(s) URL without credentials, a query string, or a fragment."}),
    );
  }
  return Effect.succeed(configured.replace(/\/+$/u, ""));
}

/**
 * Fetches the public website build environment from exp.
 *
 * @param label - The App Configuration label to read.
 * @returns The four public build variables. Fails with {@link ExpUnavailable} when exp cannot be
 * reached, answers with a non-2xx status, or returns an unusable body, and with
 * {@link ExpBuildConfigurationInvalid} naming every key whose value is missing, blank, or multi-line.
 */
export function fetchWebsiteBuildEnvironment(
  label: ExpLabel,
): Effect.Effect<WebsiteBuildEnvironment, ExpUnavailable | ExpBuildConfigurationInvalid, Environment | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const environment = yield* Environment;
    const client = yield* HttpClient.HttpClient;
    const baseUrl = yield* resolveExpBaseUrl(environment.variables);
    const token = new URL(baseUrl).origin === AZURE_EXP_ORIGIN ? yield* acquireBearerToken(environment.isCI) : undefined;

    const url = `${baseUrl}${BUILD_TIME_PATH}&label=${label}`;
    const nonce = yield* Effect.sync(() => globalThis.crypto.randomUUID().replaceAll("-", "").slice(0, 8));
    const requestId = yield* Effect.sync(() => globalThis.crypto.randomUUID().replaceAll("-", ""));
    const request = HttpClientRequest.get(url, {
      headers: {"X-Exp-Target": "website", ...expIdentityHeaders(resolveLauncherIdentity(environment.variables, nonce), requestId)},
    });
    // A transport failure or a timeout may pass on the next attempt.
    const unavailable = (error: {readonly message: string}): ExpUnavailable =>
      new ExpUnavailable({message: `exp request to ${url} failed: ${error.message}`, retryable: true});
    // A failure status keeps its own verdict (and retry policy) even when the deadline expires while its body is read.
    const statusFailure = (status: number): ExpUnavailable =>
      new ExpUnavailable({
        message: `exp returned ${status} for ${BUILD_TIME_PATH}`,
        status,
        retryable: status === 429 || status >= 500,
      });
    let receivedFailureStatus: number | undefined;
    const {response, body} = yield* Effect.gen(function* () {
      const sent = yield* client
        .execute(token === undefined ? request : HttpClientRequest.bearerToken(request, token))
        .pipe(Effect.mapError(unavailable));
      const succeeded = sent.status >= 200 && sent.status < 300;
      if (!succeeded) {
        receivedFailureStatus = sent.status;
      }
      // The status is classified before the body: a failure status keeps its own verdict (and retry policy) even when its
      // body cannot be read, and only a body that is too large is final, because exp would send the same document again.
      const text = yield* readBoundedText(sent).pipe(
        Effect.catch((error) =>
          !succeeded
            ? Effect.succeed("")
            : error._tag === "ResponseTooLarge"
              ? Effect.fail(new ExpUnavailable({message: "exp returned a response body above the size limit", status: sent.status}))
              : Effect.fail(unavailable(error)),
        ),
      );
      return {response: sent, body: text};
    }).pipe(
      Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      Effect.timeout(EXP_REQUEST_TIMEOUT),
      Effect.mapError((error) =>
        error instanceof ExpUnavailable
          ? error
          : receivedFailureStatus === undefined
            ? unavailable(error)
            : statusFailure(receivedFailureStatus),
      ),
    );

    if (response.status < 200 || response.status >= 300) {
      // Any listed key is a deterministic configuration failure that asking again cannot fix, even one the launcher does not map.
      const missing = missingRequiredKeys(body);
      if (missing.named.length > 0 || missing.unnamed > 0) {
        const unnamed =
          missing.unnamed === 0 ? [] : [`${String(missing.unnamed)} other required ${missing.unnamed === 1 ? "key" : "keys"}`];
        return yield* new ExpBuildConfigurationInvalid({
          message: `exp cannot supply the website build values: missing ${[...missing.named, ...unnamed].join(", ")}.`,
          keys: missing.named,
        });
      }
      return yield* statusFailure(response.status);
    }

    // The parser's own message can quote a fragment of the body, which holds configuration values.
    const payload = yield* Effect.try({
      try: (): unknown => JSON.parse(body),
      catch: () => new ExpUnavailable({message: "exp returned a body that is not valid JSON", status: response.status}),
    });
    const config = typeof payload === "object" && payload !== null && "config" in payload ? payload.config : undefined;
    if (typeof config !== "object" || config === null) {
      return yield* new ExpUnavailable({message: "exp build-time response missing 'config' object", status: response.status});
    }
    const document = config as Readonly<Record<string, unknown>>;

    const siteEnvironmentValue = readPublicValue(document, "Site:Environment");
    const siteName = readPublicValue(document, "Site:Name");
    const siteUrl = readPublicValue(document, "Site:Url");
    const configuredKey = readPublicValue(document, "Auth:Clerk:PublishableKey");
    // A secret key under the public key would reach a compiler argument and every client bundle.
    const publishableKey = configuredKey?.startsWith("pk_") === true ? configuredKey : undefined;
    if (siteEnvironmentValue === undefined || siteName === undefined || siteUrl === undefined || publishableKey === undefined) {
      const keys = [
        ["Site:Environment", siteEnvironmentValue],
        ["Site:Name", siteName],
        ["Site:Url", siteUrl],
        ["Auth:Clerk:PublishableKey", publishableKey],
      ].flatMap(([key, value]) => (value === undefined && key !== undefined ? [key] : []));
      return yield* new ExpBuildConfigurationInvalid({
        message: `The exp build-time document has missing, empty, multi-line, or malformed values for: ${keys.join(", ")}.`,
        keys,
      });
    }
    // The website compares SITE_ENV with the canonical upper-case label (for example the CSP choice), while
    // the stores spell it `Production` and `Development`; a value for another label would bake the wrong site.
    if (parseExpLabel(siteEnvironmentValue) !== label) {
      return yield* new ExpBuildConfigurationInvalid({
        message: `The exp build-time document for label ${label} must have Site:Environment ${label}.`,
        keys: ["Site:Environment"],
      });
    }
    return {
      SITE_ENV: label,
      SITE_NAME: siteName,
      SITE_URL: siteUrl,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: publishableKey,
    };
  });
}

/** How many times a transient exp failure is retried after the first attempt. */
const TRANSIENT_RETRIES = 2;

/** Pause before each retry. */
const TRANSIENT_RETRY_DELAY = "2 seconds";

const TRANSIENT_ATTEMPTS = TRANSIENT_RETRIES + 1;

/**
 * Fetches the public website build environment, retrying a transient exp failure.
 *
 * @remarks
 * A CI job or a build must not fail because exp answered one request with a gateway error or timed out, but a
 * deterministic failure (an unset `EXP_PROXY_URL`, a `4xx`, or a document with missing values) is never retried.
 * At most {@link TRANSIENT_RETRIES} retries are made, {@link TRANSIENT_RETRY_DELAY} apart; the last failure is reported and
 * names the attempt count. Each retry is announced on stderr, never stdout, because `exp env` output is appended to
 * `$GITHUB_ENV`.
 *
 * @param label - The App Configuration label to read.
 * @returns The four public build variables, failing as {@link fetchWebsiteBuildEnvironment} does.
 */
export function fetchWebsiteBuildEnvironmentWithRetry(
  label: ExpLabel,
): Effect.Effect<WebsiteBuildEnvironment, ExpUnavailable | ExpBuildConfigurationInvalid, Environment | HttpClient.HttpClient | Sink> {
  const attempt = (
    remaining: number,
  ): Effect.Effect<WebsiteBuildEnvironment, ExpUnavailable | ExpBuildConfigurationInvalid, Environment | HttpClient.HttpClient | Sink> =>
    fetchWebsiteBuildEnvironment(label).pipe(
      Effect.catchTag("ExpUnavailable", (error) => {
        const made = TRANSIENT_ATTEMPTS - remaining;
        if (error.retryable !== true) {
          return Effect.fail(error);
        }
        if (remaining <= 0) {
          return Effect.fail(new ExpUnavailable({...error, message: `${error.message} (after ${String(made)} attempts)`}));
        }
        return Effect.gen(function* () {
          const sink = yield* Sink;
          yield* sink.write({
            stream: "stderr",
            text: `exp attempt ${String(made)} of ${String(TRANSIENT_ATTEMPTS)} failed: ${error.message}; retrying in ${TRANSIENT_RETRY_DELAY}\n`,
          });
          yield* Effect.sleep(TRANSIENT_RETRY_DELAY);
          return yield* attempt(remaining - 1);
        });
      }),
    );
  return attempt(TRANSIENT_RETRIES);
}
