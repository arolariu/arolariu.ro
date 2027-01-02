// @vitest-environment node
/**
 * @fileoverview Tests for the exp public website build-environment helper.
 * @module scripts/commands/exp/env.test
 *
 * @remarks
 * Every case runs the real helper on the in-memory harness with scripted exp HTTP responses. Only
 * `@azure/identity` (the Azure SDK boundary) is mocked.
 */

import {Duration, Effect, Fiber} from "effect";
import {HttpClient, HttpClientError, HttpClientResponse} from "effect/http";
import {TestClock} from "effect/testing";
import {afterEach, describe, expect, it, vi} from "vitest";

import packageJson from "../../../package.json" with {type: "json"};
import {effectTest, makeTestLayer, type TestHarness} from "../../platform/testing.ts";
import {
  defaultExpLabel,
  fetchWebsiteBuildEnvironment,
  fetchWebsiteBuildEnvironmentWithRetry,
  formatBuildEnvironment,
  parseExpLabel,
  type WebsiteBuildEnvironment,
} from "./env.ts";
import {ExpBuildConfigurationInvalid, ExpUnavailable} from "./errors.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("@azure/identity");
});

const LOCAL_EXP = "http://localhost:5002";
const BUILD_TIME_PATH = "/api/v1/build-time?for=website";

const publicConfig: Readonly<Record<string, string>> = {
  "Site:Environment": "DEVELOPMENT",
  "Site:Name": "dev.arolariu.ro",
  "Site:Url": "https://localhost:3000",
  "Auth:Clerk:PublishableKey": "pk_test_exp",
};

const expectedEnvironment: WebsiteBuildEnvironment = {
  SITE_ENV: "DEVELOPMENT",
  SITE_NAME: "dev.arolariu.ro",
  SITE_URL: "https://localhost:3000",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_exp",
};

/**
 * Builds a harness whose exp answers the website build-time request.
 *
 * @param body - The scripted response body.
 * @param options - The exp base URL, response status, and CI flag.
 * @returns The harness.
 */
function expHarness(
  body: string,
  options: {readonly expUrl?: string | undefined; readonly status?: number; readonly isCI?: boolean} = {},
): TestHarness {
  const variables = options.expUrl === undefined ? {} : {EXP_PROXY_URL: options.expUrl};
  return makeTestLayer({
    environment: {variables, isCI: options.isCI ?? false},
    http: [{match: (request) => request.url.includes(BUILD_TIME_PATH), respond: {status: options.status ?? 200, body}}],
  });
}

describe("fetchWebsiteBuildEnvironment", () => {
  {
    const secretConfig = {...publicConfig, "Auth:Clerk:SecretKey": "sk_test_must_not_leak", "Auth:JWT:Secret": "jwt_must_not_leak"};
    const harness = expHarness(JSON.stringify({config: secretConfig}), {expUrl: LOCAL_EXP});
    effectTest(
      "maps_exp_keys_to_website_variables_and_omits_secret_keys_even_if_exp_returns_them",
      () =>
        Effect.gen(function* () {
          // Act
          const environment = yield* fetchWebsiteBuildEnvironment("DEVELOPMENT");

          // Assert
          expect(environment).toEqual(expectedEnvironment);
          expect(Object.keys(environment)).toEqual(["SITE_ENV", "SITE_NAME", "SITE_URL", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]);
          expect(JSON.stringify(environment)).not.toMatch(/must_not_leak/u);
        }),
      harness.layer,
    );
  }

  {
    const harness = expHarness(JSON.stringify({config: {...publicConfig, "Site:Environment": "Development"}}), {expUrl: LOCAL_EXP});
    effectTest(
      "normalizes_the_site_environment_to_the_canonical_upper_case_label",
      () =>
        Effect.gen(function* () {
          // Act
          const environment = yield* fetchWebsiteBuildEnvironment("DEVELOPMENT");

          // Assert
          expect(environment.SITE_ENV).toBe("DEVELOPMENT");
        }),
      harness.layer,
    );
  }

  for (const siteEnvironment of ["Production", "Staging"]) {
    const harness = expHarness(JSON.stringify({config: {...publicConfig, "Site:Environment": siteEnvironment}}), {expUrl: LOCAL_EXP});
    effectTest(
      `rejects_site_environment_${siteEnvironment}_for_the_DEVELOPMENT_label`,
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("DEVELOPMENT"));

          // Assert
          expect(error).toEqual(
            new ExpBuildConfigurationInvalid({
              message: "The exp build-time document for label DEVELOPMENT must have Site:Environment DEVELOPMENT.",
              keys: ["Site:Environment"],
            }),
          );
        }),
      harness.layer,
    );
  }

  {
    const harness = expHarness(JSON.stringify({config: publicConfig}), {expUrl: `${LOCAL_EXP}/`});
    effectTest(
      "sends_website_target_header_and_label_without_a_bearer_token_for_a_local_exp",
      () =>
        Effect.gen(function* () {
          // Act
          yield* fetchWebsiteBuildEnvironment("DEVELOPMENT");

          // Assert
          const [call, ...others] = harness.httpCalls();
          expect(others).toEqual([]);
          expect({method: call?.method, url: call?.url}).toEqual({method: "GET", url: `${LOCAL_EXP}${BUILD_TIME_PATH}&label=DEVELOPMENT`});
          expect(call?.headers["x-exp-target"]).toBe("website");
          expect(call?.headers["authorization"]).toBeUndefined();
        }),
      harness.layer,
    );
  }

  {
    const harness = expHarness(JSON.stringify({config: publicConfig}), {expUrl: LOCAL_EXP});
    effectTest(
      "identifies_the_launcher_to_exp_with_a_fresh_request_id_per_request",
      () =>
        Effect.gen(function* () {
          // Act
          yield* fetchWebsiteBuildEnvironment("DEVELOPMENT");
          yield* fetchWebsiteBuildEnvironment("DEVELOPMENT");

          // Assert
          const [first, second] = harness.httpCalls();
          expect(first?.headers["x-exp-client"]).toBe("website-build");
          expect(first?.headers["x-exp-version"]).toBe(packageJson.version);
          expect(first?.headers["x-exp-instance"]).toMatch(/^local-[0-9a-f]{8}$/u);
          expect(first?.headers["user-agent"]).toBe(`website-build/${packageJson.version}`);
          expect(first?.headers["x-request-id"]).toMatch(/^[0-9a-f]{32}$/u);
          expect(second?.headers["x-request-id"]).toMatch(/^[0-9a-f]{32}$/u);
          expect(second?.headers["x-request-id"]).not.toBe(first?.headers["x-request-id"]);
        }),
      harness.layer,
    );
  }

  {
    const {"Site:Name": _omitted, ...withoutName} = publicConfig;
    const harness = expHarness(JSON.stringify({config: {...withoutName, "Site:Url": "   "}}), {expUrl: LOCAL_EXP});
    effectTest(
      "fails_naming_missing_or_empty_keys_and_emits_nothing",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("DEVELOPMENT"));

          // Assert
          // Error equality does not compare the message, so the message and keys are asserted explicitly.
          expect(error).toBeInstanceOf(ExpBuildConfigurationInvalid);
          expect(error.message).toBe(
            "The exp build-time document has missing, empty, multi-line, or malformed values for: Site:Name, Site:Url.",
          );
          expect(error).toMatchObject({keys: ["Site:Name", "Site:Url"]});
          expect(harness.output()).toEqual([]);
        }),
      harness.layer,
    );
  }

  {
    // A secret key stored under the public key must never become a build argument or a CI environment value.
    const harness = expHarness(JSON.stringify({config: {...publicConfig, "Auth:Clerk:PublishableKey": "sk_test_must_not_leak"}}), {
      expUrl: LOCAL_EXP,
    });
    effectTest(
      "rejects_a_clerk_key_that_is_not_publishable_without_echoing_it",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("DEVELOPMENT"));

          // Assert
          expect(error).toBeInstanceOf(ExpBuildConfigurationInvalid);
          expect(error).toMatchObject({keys: ["Auth:Clerk:PublishableKey"]});
          expect(error.message).toContain("malformed");
          expect(JSON.stringify(error)).not.toContain("must_not_leak");
          expect(error.message).not.toContain("must_not_leak");
        }),
      harness.layer,
    );
  }

  {
    const harness = expHarness(JSON.stringify({config: {...publicConfig, "Site:Name": "dev\nINJECTED=1"}}), {expUrl: LOCAL_EXP});
    effectTest(
      "rejects_values_that_could_inject_environment_lines_without_echoing_them",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("DEVELOPMENT"));

          // Assert
          expect(error).toBeInstanceOf(ExpBuildConfigurationInvalid);
          expect(error).toMatchObject({keys: ["Site:Name"]});
          expect(JSON.stringify(error)).not.toContain("INJECTED");
        }),
      harness.layer,
    );
  }

  {
    const harness = expHarness(JSON.stringify({config: publicConfig}));
    effectTest(
      "fails_without_EXP_PROXY_URL_and_sends_no_request",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("DEVELOPMENT"));

          // Assert
          expect(error).toBeInstanceOf(ExpUnavailable);
          expect(error.message).toContain("EXP_PROXY_URL");
          expect(harness.httpCalls()).toEqual([]);
        }),
      harness.layer,
    );
  }

  {
    const harness = expHarness("down", {expUrl: LOCAL_EXP, status: 503});
    effectTest(
      "fails_when_exp_returns_a_non_success_status",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("DEVELOPMENT"));

          // Assert
          expect(error).toEqual(
            new ExpUnavailable({message: "exp returned 503 for /api/v1/build-time?for=website", status: 503, retryable: true}),
          );
        }),
      harness.layer,
    );
  }

  {
    // exp answers 500 with the key names it could not resolve; only those names may reach the caller.
    const harness = expHarness(
      JSON.stringify({
        error: "Missing required keys.",
        missingRequiredKeys: [
          "Auth:Clerk:PublishableKey",
          "Site:Url",
          "not a key; rm -rf /",
          "bareSecretLookingTokenWithoutColon0123456789",
          "user:credentialLookingSentinel0123",
          "Auth:Clerk:SecretKey",
        ],
      }),
      {expUrl: LOCAL_EXP, status: 500},
    );
    effectTest(
      "translates_exps_missing_required_keys_error_into_an_allow_listed_failure",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("DEVELOPMENT"));

          // Assert
          expect(error).toBeInstanceOf(ExpBuildConfigurationInvalid);
          expect(error.message).toBe(
            "exp cannot supply the website build values: missing Auth:Clerk:PublishableKey, Site:Url, 4 other required keys.",
          );
          expect(error).toMatchObject({keys: ["Auth:Clerk:PublishableKey", "Site:Url"]});
          expect(JSON.stringify(error)).not.toContain("rm -rf");
          expect(JSON.stringify(error)).not.toContain("bareSecretLookingToken");
          // Only the four keys the launcher maps may be named, so even a colon-shaped value cannot reach the output.
          expect(JSON.stringify(error)).not.toContain("credentialLookingSentinel");
          expect(JSON.stringify(error)).not.toContain("Auth:Clerk:SecretKey");
        }),
      harness.layer,
    );
  }

  for (const [label, configured] of [
    ["credentials", "http://operator:hunter2sentinel@localhost:5002"],
    ["a query string", "http://localhost:5002?token=hunter2sentinel"],
    ["a fragment", "http://localhost:5002#hunter2sentinel"],
    ["a non-http scheme", "ftp://localhost:5002"],
  ] as const) {
    const harness = expHarness(JSON.stringify({config: publicConfig}), {expUrl: configured});
    effectTest(
      `rejects_an_EXP_PROXY_URL_with_${label.replaceAll(" ", "_")}_without_sending_a_request_or_echoing_it`,
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("DEVELOPMENT"));

          // Assert
          expect(error).toBeInstanceOf(ExpUnavailable);
          expect(error.message).toContain("EXP_PROXY_URL");
          expect(error.message).not.toContain("hunter2sentinel");
          expect(error.message).not.toContain("operator");
          expect(harness.httpCalls()).toEqual([]);
        }),
      harness.layer,
    );
  }

  {
    const harness = expHarness('{"config": {"Auth:Clerk:PublishableKey": "sentinel-secret-value" ', {expUrl: LOCAL_EXP});
    effectTest(
      "reports_a_malformed_body_with_a_fixed_message_that_never_echoes_it",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("DEVELOPMENT"));

          // Assert
          expect(error).toBeInstanceOf(ExpUnavailable);
          expect(error.message).toBe("exp returned a body that is not valid JSON");
          expect(error).toMatchObject({status: 200});
          expect(JSON.stringify(error)).not.toContain("sentinel-secret-value");
        }),
      harness.layer,
    );
  }

  {
    const harness = expHarness(JSON.stringify({unrelated: true}), {expUrl: LOCAL_EXP});
    effectTest(
      "fails_when_the_response_has_no_config_object",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("DEVELOPMENT"));

          // Assert
          expect(error).toEqual(new ExpUnavailable({message: "exp build-time response missing 'config' object", status: 200}));
        }),
      harness.layer,
    );
  }

  {
    const harness = expHarness(JSON.stringify({config: {...publicConfig, "Site:Environment": "PRODUCTION"}}), {
      expUrl: "https://exp.arolariu.ro",
    });
    effectTest(
      "sends_a_bearer_token_only_to_the_cloud_exp_origin",
      () =>
        Effect.gen(function* () {
          // Arrange
          const getToken = vi.fn(async () => ({token: "tok-123", expiresOnTimestamp: 0}));
          vi.doMock("@azure/identity", () => ({
            AzureCliCredential: class {
              public getToken = getToken;
            },
            DefaultAzureCredential: class {
              public getToken = getToken;
            },
          }));

          // Act
          yield* fetchWebsiteBuildEnvironment("PRODUCTION");

          // Assert
          expect(getToken).toHaveBeenCalledWith("api://950ac239-5c2c-4759-bd83-911e68f6a8c9/.default");
          expect(harness.httpCalls().map((request) => [request.url, request.headers["authorization"]])).toEqual([
            [`https://exp.arolariu.ro${BUILD_TIME_PATH}&label=PRODUCTION`, "Bearer tok-123"],
          ]);
          expect(harness.output().some((record) => record.text.includes("tok-123"))).toBe(false);
        }),
      harness.layer,
    );
  }

  {
    const harness = expHarness(JSON.stringify({config: publicConfig}), {expUrl: "https://exp.arolariu.ro"});
    effectTest(
      "fails_without_sending_a_request_when_the_cloud_token_cannot_be_acquired",
      () =>
        Effect.gen(function* () {
          // Arrange
          vi.doMock("@azure/identity", () => ({
            AzureCliCredential: class {
              public getToken = async (): Promise<never> => {
                throw new Error("no az login");
              };
            },
            DefaultAzureCredential: class {
              public getToken = async (): Promise<never> => {
                throw new Error("no az login");
              };
            },
          }));

          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("PRODUCTION"));

          // Assert
          expect(error).toEqual(new ExpUnavailable({message: "Could not acquire an exp access token: no az login"}));
          expect(harness.httpCalls()).toEqual([]);
        }),
      harness.layer,
    );
  }
});

describe("formatBuildEnvironment", () => {
  it("renders_json_with_a_trailing_newline", () => {
    expect(formatBuildEnvironment(expectedEnvironment, "json")).toBe(`${JSON.stringify(expectedEnvironment, null, 2)}\n`);
  });

  it("renders_github_env_as_one_assignment_per_line", () => {
    expect(formatBuildEnvironment(expectedEnvironment, "github-env")).toBe(
      [
        "SITE_ENV=DEVELOPMENT",
        "SITE_NAME=dev.arolariu.ro",
        "SITE_URL=https://localhost:3000",
        "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_exp",
        "",
      ].join("\n"),
    );
  });

  it("renders_build_args_as_one_build_arg_flag_per_line", () => {
    expect(formatBuildEnvironment(expectedEnvironment, "build-args")).toBe(
      [
        "--build-arg SITE_ENV=DEVELOPMENT",
        "--build-arg SITE_NAME=dev.arolariu.ro",
        "--build-arg SITE_URL=https://localhost:3000",
        "--build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_exp",
        "",
      ].join("\n"),
    );
  });

  it("keeps_a_value_with_spaces_unquoted_on_its_own_line_for_line_oriented_consumers", () => {
    // Act
    const rendered = formatBuildEnvironment({...expectedEnvironment, SITE_NAME: "Dev Site (staging)"}, "build-args");

    // Assert
    expect(rendered.split("\n")).toContain("--build-arg SITE_NAME=Dev Site (staging)");
  });
});

describe("exp label resolution", () => {
  it.each([
    ["production", "PRODUCTION"],
    [" Development ", "DEVELOPMENT"],
  ])("parseExpLabel_accepts_%j_case_insensitively", (value, expected) => {
    expect(parseExpLabel(value)).toBe(expected);
  });

  it("parseExpLabel_rejects_any_other_value", () => {
    expect(parseExpLabel("staging")).toBeUndefined();
  });

  it.each([
    [{SITE_ENV: "PRODUCTION"}, "PRODUCTION"],
    [{SITE_ENV: "production"}, "PRODUCTION"],
    [{SITE_ENV: "Development"}, "DEVELOPMENT"],
    [{SITE_ENV: "  "}, "DEVELOPMENT"],
    [{}, "DEVELOPMENT"],
  ])("defaultExpLabel_derives_the_label_from_SITE_ENV_%j", (variables, expected) => {
    expect(defaultExpLabel(variables)).toBe(expected);
  });

  it.each([{SITE_ENV: "staging"}, {SITE_ENV: "prod"}])("defaultExpLabel_rejects_an_unknown_SITE_ENV_%j", (variables) => {
    // A mistyped environment must not silently build the DEVELOPMENT site.
    expect(defaultExpLabel(variables)).toBeUndefined();
  });
});

describe("fetchWebsiteBuildEnvironmentWithRetry", () => {
  /**
   * Builds a harness whose exp answers with each scripted status in turn, then keeps repeating the last one.
   *
   * @param statuses - The statuses, in request order.
   * @returns The harness.
   */
  function sequencedHarness(statuses: readonly number[]): TestHarness {
    let requests = 0;
    return makeTestLayer({
      environment: {variables: {EXP_PROXY_URL: LOCAL_EXP}, isCI: false},
      http: [
        {
          match: () => true,
          get respond() {
            const status = statuses[Math.min(requests++, statuses.length - 1)] ?? 500;
            return {status, body: status === 200 ? JSON.stringify({config: publicConfig}) : "down"};
          },
        },
      ],
    });
  }

  {
    const harness = sequencedHarness([503, 200]);
    effectTest(
      "recovers_when_exp_answers_a_transient_failure_once",
      () =>
        Effect.gen(function* () {
          // Act
          const fiber = yield* Effect.forkChild(fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT"));
          yield* TestClock.adjust(Duration.seconds(10));
          const environment = yield* Fiber.join(fiber);

          // Assert
          expect(environment).toEqual(expectedEnvironment);
          expect(harness.httpCalls()).toHaveLength(2);
        }),
      harness.layer,
    );
  }

  {
    const harness = sequencedHarness([503, 200]);
    effectTest(
      "announces_each_retry_on_stderr_and_keeps_stdout_clean_for_github_env",
      () =>
        Effect.gen(function* () {
          // Act
          const fiber = yield* Effect.forkChild(fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT"));
          yield* TestClock.adjust(Duration.seconds(10));
          yield* Fiber.join(fiber);

          // Assert: a recovered run still leaves a trace, so a flapping exp is noticed; nothing reaches stdout.
          expect(harness.output().filter((record) => record.stream === "stdout")).toEqual([]);
          const notices = harness.output().filter((record) => record.stream === "stderr");
          expect(notices).toHaveLength(1);
          expect(notices[0]?.text).toContain("exp attempt 1 of 3 failed");
          expect(notices[0]?.text).toContain("exp returned 503");
          expect(notices[0]?.text).toContain("retrying in 2 seconds");
        }),
      harness.layer,
    );
  }

  {
    const harness = sequencedHarness([503]);
    effectTest(
      "gives_up_after_two_retries_and_reports_the_last_failure",
      () =>
        Effect.gen(function* () {
          // Act
          const fiber = yield* Effect.forkChild(Effect.flip(fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT")));
          yield* TestClock.adjust(Duration.seconds(30));
          const error = yield* Fiber.join(fiber);

          // Assert
          expect(error).toBeInstanceOf(ExpUnavailable);
          expect(error).toMatchObject({status: 503, retryable: true});
          expect(error.message).toContain("after 3 attempts");
          expect(harness.httpCalls()).toHaveLength(3);
          expect(harness.output().filter((record) => record.stream === "stderr")).toHaveLength(2);
        }),
      harness.layer,
    );
  }

  for (const status of [400, 401, 403, 404]) {
    const harness = sequencedHarness([status]);
    effectTest(
      `does_not_retry_a_${String(status)}_response`,
      () =>
        Effect.gen(function* () {
          // Act
          const fiber = yield* Effect.forkChild(Effect.flip(fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT")));
          yield* TestClock.adjust(Duration.seconds(30));
          const error = yield* Fiber.join(fiber);

          // Assert
          expect(error).toMatchObject({status});
          expect(error.message).not.toContain("attempts");
          expect(harness.httpCalls()).toHaveLength(1);
          expect(harness.output()).toEqual([]);
        }),
      harness.layer,
    );
  }

  {
    const harness = sequencedHarness([429, 200]);
    effectTest(
      "retries_a_rate_limited_response",
      () =>
        Effect.gen(function* () {
          // Act
          const fiber = yield* Effect.forkChild(fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT"));
          yield* TestClock.adjust(Duration.seconds(10));
          yield* Fiber.join(fiber);

          // Assert
          expect(harness.httpCalls()).toHaveLength(2);
        }),
      harness.layer,
    );
  }

  /**
   * Builds an HTTP client that answers each scripted step in turn, then keeps repeating the last one.
   *
   * @param steps - `transport` fails the request, `hang` never answers, `stalled-<status>` sends that status and then never
   * finishes its body, a number answers that status with a valid document or "down".
   * @returns The client and its request counter.
   */
  function scriptedClient(steps: readonly ("transport" | "hang" | `stalled-${string}` | number)[]): {
    readonly client: HttpClient.HttpClient;
    calls: () => number;
  } {
    let requests = 0;
    const client = HttpClient.make((request) => {
      const step = steps[Math.min(requests++, steps.length - 1)] ?? "transport";
      if (step === "transport") {
        return Effect.fail(new HttpClientError.HttpClientError({reason: new HttpClientError.TransportError({request})}));
      }
      if (step === "hang") {
        return Effect.never;
      }
      if (typeof step === "string") {
        const status = Number(step.slice("stalled-".length));
        return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(new ReadableStream<Uint8Array>({}), {status})));
      }
      return Effect.succeed(
        HttpClientResponse.fromWeb(request, new Response(step === 200 ? JSON.stringify({config: publicConfig}) : "down", {status: step})),
      );
    });
    return {client, calls: () => requests};
  }

  {
    const harness = sequencedHarness([200]);
    const {client, calls} = scriptedClient(["transport", "transport", 200]);
    effectTest(
      "retries_a_transport_failure_and_then_succeeds",
      () =>
        Effect.gen(function* () {
          // Act
          const fiber = yield* Effect.forkChild(
            fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT").pipe(Effect.provideService(HttpClient.HttpClient, client)),
          );
          yield* TestClock.adjust(Duration.seconds(10));
          const environment = yield* Fiber.join(fiber);

          // Assert
          expect(environment).toEqual(expectedEnvironment);
          expect(calls()).toBe(3);
        }),
      harness.layer,
    );
  }

  {
    const harness = sequencedHarness([200]);
    const {client, calls} = scriptedClient(["hang"]);
    effectTest(
      "retries_a_request_that_times_out_and_reports_a_retryable_failure_at_the_end",
      () =>
        Effect.gen(function* () {
          // Act
          const fiber = yield* Effect.forkChild(
            Effect.flip(fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT").pipe(Effect.provideService(HttpClient.HttpClient, client))),
          );
          yield* TestClock.adjust(Duration.seconds(120));
          const error = yield* Fiber.join(fiber);

          // Assert
          expect(error).toBeInstanceOf(ExpUnavailable);
          expect(error).toMatchObject({retryable: true});
          expect(calls()).toBe(3);
        }),
      harness.layer,
    );
  }

  for (const status of [401, 403, 404]) {
    const harness = sequencedHarness([200]);
    const {client, calls} = scriptedClient([`stalled-${String(status)}`, 200]);
    effectTest(
      `reports_a_${String(status)}_once_when_its_body_stalls_instead_of_retrying_it`,
      () =>
        Effect.gen(function* () {
          // Act
          const fiber = yield* Effect.forkChild(
            Effect.flip(fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT").pipe(Effect.provideService(HttpClient.HttpClient, client))),
          );
          yield* TestClock.adjust(Duration.seconds(120));
          const error = yield* Fiber.join(fiber);

          // Assert: the received status keeps its verdict; a later 200 must not hide it.
          expect(error).toMatchObject({status});
          expect(error).not.toMatchObject({retryable: true});
          expect(calls()).toBe(1);
        }),
      harness.layer,
    );
  }

  {
    const harness = sequencedHarness([200]);
    const {client, calls} = scriptedClient(["stalled-503", 200]);
    effectTest(
      "still_retries_a_503_whose_body_stalls",
      () =>
        Effect.gen(function* () {
          // Act
          const fiber = yield* Effect.forkChild(
            fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT").pipe(Effect.provideService(HttpClient.HttpClient, client)),
          );
          yield* TestClock.adjust(Duration.seconds(120));
          const environment = yield* Fiber.join(fiber);

          // Assert
          expect(environment).toEqual(expectedEnvironment);
          expect(calls()).toBe(2);
        }),
      harness.layer,
    );
  }

  {
    const oversized = "x".repeat(10 * 1024 * 1024 + 1);
    const harness = makeTestLayer({
      environment: {variables: {EXP_PROXY_URL: LOCAL_EXP}, isCI: false},
      http: [{match: () => true, respond: {status: 200, body: oversized}}],
    });
    effectTest(
      "does_not_retry_a_success_body_that_exceeds_the_size_limit",
      () =>
        Effect.gen(function* () {
          // Act
          const fiber = yield* Effect.forkChild(Effect.flip(fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT")));
          yield* TestClock.adjust(Duration.seconds(30));
          const error = yield* Fiber.join(fiber);

          // Assert
          expect(error).toBeInstanceOf(ExpUnavailable);
          expect(error).toMatchObject({status: 200});
          expect(error).not.toMatchObject({retryable: true});
          expect(harness.httpCalls()).toHaveLength(1);
        }),
      harness.layer,
    );
  }

  {
    const oversized = "x".repeat(10 * 1024 * 1024 + 1);
    const harness = makeTestLayer({
      environment: {variables: {EXP_PROXY_URL: LOCAL_EXP}, isCI: false},
      http: [{match: () => true, respond: {status: 503, body: oversized}}],
    });
    effectTest(
      "classifies_a_failure_status_before_reading_its_body",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironment("DEVELOPMENT"));

          // Assert
          expect(error).toMatchObject({status: 503, retryable: true});
          expect(error.message).toBe("exp returned 503 for /api/v1/build-time?for=website");
        }),
      harness.layer,
    );
  }

  {
    // exp lists required keys the launcher does not map (here the Clerk secret and a key of the API document): the failure is just as
    // deterministic, so it must not be retried, and only a count of the unnamed keys may reach the output.
    const harness = expHarness(
      JSON.stringify({
        error: "Missing required keys.",
        missingRequiredKeys: ["Auth:Clerk:SecretKey", "Auth:JWT:Issuer", "Auth:Clerk:SecretKey"],
      }),
      {expUrl: LOCAL_EXP, status: 500},
    );
    effectTest(
      "does_not_retry_an_exp_failure_that_lists_only_keys_the_launcher_does_not_map",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT"));

          // Assert
          expect(error).toBeInstanceOf(ExpBuildConfigurationInvalid);
          expect(error.message).toBe("exp cannot supply the website build values: missing 2 other required keys.");
          expect(error).toMatchObject({keys: []});
          expect(JSON.stringify(error)).not.toContain("Auth:JWT:Issuer");
          expect(harness.httpCalls()).toHaveLength(1);
        }),
      harness.layer,
    );
  }

  {
    // A document with missing values is deterministic: asking again cannot fix it.
    const harness = expHarness(JSON.stringify({config: {...publicConfig, "Site:Name": ""}}), {expUrl: LOCAL_EXP});
    effectTest(
      "does_not_retry_a_document_with_missing_values",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(fetchWebsiteBuildEnvironmentWithRetry("DEVELOPMENT"));

          // Assert
          expect(error).toBeInstanceOf(ExpBuildConfigurationInvalid);
          expect(harness.httpCalls()).toHaveLength(1);
        }),
      harness.layer,
    );
  }
});
