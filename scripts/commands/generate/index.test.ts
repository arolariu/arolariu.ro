// @vitest-environment node
/**
 * @fileoverview Orchestration contract tests for the Effect generation orchestrator.
 * @module scripts/commands/generate/index.test
 *
 * @remarks
 * Leaf behavior comes from the in-memory harness (seeded locale files and the test clock), never
 * from stubbing the leaf modules.
 */

import {join} from "node:path";

import {Effect, FileSystem, type Scope} from "effect";
import {TestClock} from "effect/testing";
import {describe, expect} from "vitest";

import {effectTest, makeTestLayer, repositoryFixtureRoot, type TestHarness, type TestLayerOptions} from "../../platform/testing.ts";
import {renderGenerateCompletion} from "./cli.ts";
import {runGenerate, type GenerateInput} from "./index.ts";
import type {GenerateRequirements} from "./types.ts";

/** Fixed clock time of every generated timestamp. */
const FIXED_NOW = Date.parse("2026-08-19T00:00:00.000Z");

/** Locale directory read by the i18n generator. */
const MESSAGES = join(repositoryFixtureRoot, "sites", "arolariu.ro", "messages");

/** GraphQL placeholder written by the gql generator. */
const GQL_PLACEHOLDER = join(repositoryFixtureRoot, "scripts", "__generated__", "gql", "README.placeholder.txt");

/** Locale files whose keys already match English. */
const SYNCHRONIZED_LOCALES: Readonly<Record<string, string>> = {
  [join(MESSAGES, "en.json")]: JSON.stringify({greeting: "Hello"}),
  [join(MESSAGES, "ro.json")]: JSON.stringify({greeting: "Salut"}),
  [join(MESSAGES, "fr.json")]: JSON.stringify({greeting: "Bonjour"}),
};

/** Locale files where Romanian lacks one English key. */
const UNSYNCHRONIZED_LOCALES: Readonly<Record<string, string>> = {
  [join(MESSAGES, "en.json")]: JSON.stringify({greeting: "Hello", farewell: "Goodbye"}),
  [join(MESSAGES, "ro.json")]: JSON.stringify({greeting: "Salut"}),
  [join(MESSAGES, "fr.json")]: JSON.stringify({greeting: "Bonjour", farewell: "Au revoir"}),
};

/** Locale files where Romanian carries a key English lacks. */
const EXTRA_KEY_LOCALES: Readonly<Record<string, string>> = {
  [join(MESSAGES, "en.json")]: JSON.stringify({greeting: "Hello"}),
  [join(MESSAGES, "ro.json")]: JSON.stringify({greeting: "Salut", extra: "Suplimentar"}),
  [join(MESSAGES, "fr.json")]: JSON.stringify({greeting: "Bonjour"}),
};

/** Workspace manifests the artifact generator reads. */
const WORKSPACE_FILES: Readonly<Record<string, string>> = {
  "package.json": JSON.stringify({name: "@arolariu/monorepo"}),
  "sites/arolariu.ro/package.json": JSON.stringify({}),
};

/**
 * Builds a harness whose leaves all succeed unless `overrides` change the fixtures.
 *
 * @param overrides - Harness options replacing the defaults.
 * @returns The harness.
 */
function generateHarness(overrides: TestLayerOptions = {}): TestHarness {
  return makeTestLayer({
    context: "test::generate",
    files: {...SYNCHRONIZED_LOCALES, ...WORKSPACE_FILES},
    ...overrides,
    environment: {platform: "linux", ...overrides.environment},
    clock: "test",
  });
}

/**
 * Registers one orchestrator test on a fresh harness.
 *
 * @param name - The test name.
 * @param overrides - Harness options replacing the defaults.
 * @param body - The test body; the test clock is set first.
 */
function generateTest(
  name: string,
  overrides: TestLayerOptions,
  body: (harness: TestHarness) => Effect.Effect<void, unknown, GenerateRequirements | TestClock.TestClock | Scope.Scope>,
): void {
  const harness = generateHarness(overrides);
  effectTest(
    name,
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(FIXED_NOW);
        yield* body(harness);
      }),
    harness.layer,
  );
}

/**
 * Builds an orchestrator input selecting `tasks`.
 *
 * @param tasks - Selected task names.
 * @param verbose - Whether verbose mode is on.
 * @returns The input.
 */
function select(tasks: readonly ("i18n" | "gql" | "artifacts")[], verbose = false): GenerateInput {
  return {
    verbose,
    i18n: tasks.includes("i18n"),
    gql: tasks.includes("gql"),
    artifacts: tasks.includes("artifacts"),
  };
}

/**
 * Returns every output record as stream/text pairs without the trailing newline.
 *
 * @param harness - The harness that captured the run.
 * @returns The records in order.
 */
function records(harness: TestHarness): readonly Readonly<{stream: string; text: string}>[] {
  return harness.output().map(({stream, text}) => ({stream, text: text.replace(/\n$/u, "")}));
}

/**
 * Reads one harness file.
 *
 * @param path - Absolute path.
 * @returns The file text.
 */
function readText(path: string): Effect.Effect<string, unknown, FileSystem.FileSystem> {
  return Effect.flatMap(Effect.service(FileSystem.FileSystem), (fs) => fs.readFileString(path));
}

describe("runGenerate", () => {
  generateTest("characterizes the exact success lines when every selected task completes", {}, (harness) =>
    Effect.gen(function* () {
      // Act
      const result = yield* runGenerate(select(["i18n", "gql", "artifacts"]));
      yield* renderGenerateCompletion(result);

      // Assert
      expect(result).toEqual({selected: ["i18n", "gql", "artifacts"], completed: ["i18n", "gql", "artifacts"]});
      expect(records(harness).slice(-9)).toEqual([
        {stream: "stdout", text: "[arolariu::test::generate] ℹ️ Running internationalization (i18n) generator..."},
        {stream: "stdout", text: "[arolariu::test::generate] ✅ i18n synchronization completed with 0 missing key(s) added."},
        {stream: "stdout", text: "[arolariu::test::generate] ℹ️ Running GraphQL types generator..."},
        {stream: "stdout", text: "[arolariu::test::generate] ✅ GraphQL generation completed (placeholder)."},
        {stream: "stdout", text: "[arolariu::test::generate] ℹ️ Running Website license preparation..."},
        {stream: "stdout", text: "[arolariu::test::generate] ✅ Generated 1 Website license file(s)."},
        {stream: "stdout", text: ""},
        {stream: "stdout", text: "[arolariu::test::generate] ✅ All requested generation tasks completed."},
        {stream: "stdout", text: "   Executed 3 task(s)."},
      ]);
    }),
  );

  generateTest("runs selected tasks in fixed order", {}, (harness) =>
    Effect.gen(function* () {
      // Act
      const result = yield* runGenerate(select(["artifacts", "gql"]));

      // Assert
      expect(result).toEqual({selected: ["gql", "artifacts"], completed: ["gql", "artifacts"]});
      const texts = records(harness).map((record) => record.text);
      const gqlSummary = texts.indexOf("[arolariu::test::generate] ✅ GraphQL generation completed (placeholder).");
      const artifactsSummary = texts.indexOf("[arolariu::test::generate] ✅ Generated 1 Website license file(s).");
      expect(gqlSummary).toBeGreaterThan(-1);
      expect(artifactsSummary).toBeGreaterThan(gqlSummary);
      expect(harness.httpCalls()).toEqual([]);
    }),
  );

  generateTest("runs every leaf silently so the orchestrator is the only renderer", {}, (harness) =>
    Effect.gen(function* () {
      // Act
      yield* runGenerate(select(["gql", "artifacts"]));

      // Assert
      const texts = records(harness).map((record) => record.text);
      expect(texts.filter((text) => text === "🔧 Configuration:")).toHaveLength(1);
      expect(texts.filter((text) => text.includes("GraphQL generation completed"))).toHaveLength(1);
      expect(texts.some((text) => text.includes("[Frontend licenses]"))).toBe(false);
    }),
  );

  generateTest("renders the banner and the selected-task configuration", {verbose: true}, (harness) =>
    Effect.gen(function* () {
      // Act
      yield* runGenerate(select(["gql"], true));

      // Assert
      expect(
        records(harness)
          .slice(0, 15)
          .map((record) => record.text),
      ).toEqual([
        "",
        "╔══════════════════════════════════════════════════════════════════╗",
        "║          ||arolariu.ro|| Generation Orchestrator                 ║",
        "╚══════════════════════════════════════════════════════════════════╝",
        "",
        "🔧 Configuration:",
        "",
        "   Verbose: ✅ Enabled",
        `   Working Directory: ${repositoryFixtureRoot}`,
        "   Selected Tasks:",
        "     • i18n (✗)",
        "     • GraphQL (✓)",
        "     • Artifacts (✗)",
        "",
        "[arolariu::test::generate] ℹ️ Running GraphQL types generator...",
      ]);
    }),
  );

  generateTest("stops at the first failing task", {files: {...EXTRA_KEY_LOCALES}}, (harness) =>
    Effect.gen(function* () {
      // Act
      const result = yield* runGenerate(select(["i18n", "gql"]));

      // Assert
      expect(result).toEqual({selected: ["i18n", "gql"], completed: [], failed: "i18n"});
      expect(records(harness).filter((record) => record.stream === "stderr")).toEqual([
        {
          stream: "stderr",
          text: "[arolariu::test::generate] ⛔ The internationalization (i18n) generator failed: [arolariu.ro::compareMessageKeysNaive] Current translation file has extra keys that are not present in the base translation file!",
        },
      ]);
      expect(harness.files().has(GQL_PLACEHOLDER.replaceAll("\\", "/"))).toBe(false);
    }),
  );

  generateTest("stops when the i18n generator changed locale files", {files: {...UNSYNCHRONIZED_LOCALES}}, (harness) =>
    Effect.gen(function* () {
      // Act
      const result = yield* runGenerate(select(["i18n", "gql"]));

      // Assert
      expect(result).toEqual({selected: ["i18n", "gql"], completed: [], failed: "i18n"});
      expect(JSON.parse(yield* readText(join(MESSAGES, "ro.json")))).toEqual({greeting: "Salut", farewell: ""});
      expect(records(harness).filter((record) => record.stream === "stderr")).toEqual([
        {stream: "stderr", text: "[arolariu::test::generate] ⚠️ i18n synchronization completed with 1 missing key(s) added."},
        {
          stream: "stderr",
          text: "[arolariu::test::generate] ⚠️ The internationalization (i18n) generator reported a nonzero result; later generators were skipped.",
        },
      ]);
      expect(harness.files().has(GQL_PLACEHOLDER.replaceAll("\\", "/"))).toBe(false);
    }),
  );

  generateTest("characterizes the exact no-task human tail: one warning, one tip, and no completion line", {}, (harness) =>
    Effect.gen(function* () {
      // Act
      const result = yield* runGenerate(select([]));
      yield* renderGenerateCompletion(result);

      // Assert
      expect(result).toEqual({selected: [], completed: []});
      expect(records(harness).slice(-3)).toEqual([
        {stream: "stdout", text: ""},
        {stream: "stderr", text: "[arolariu::test::generate] ⚠️ No generation tasks selected. Nothing to do."},
        {stream: "stdout", text: "   Tip: Pass one or more tasks (e.g. npm run generate -- i18n gql artifacts)."},
      ]);
      expect(harness.processCalls()).toEqual([]);
      expect(harness.httpCalls()).toEqual([]);
    }),
  );
});
