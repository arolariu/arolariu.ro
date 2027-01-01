/**
 * @fileoverview React workspace and Playwright setup phase.
 * @module scripts/commands/setup/phases/react
 *
 * @remarks
 * Every read-only React observation (installed package inventory, the `@arolariu/components`
 * registry dependency, generated artifacts, i18n and framework contracts, and the installed
 * Playwright browser inventory) is consumed exclusively through `context.inspection.inspect("packages")`
 * and `context.inspection.inspect("react")`. This phase never runs `npm ls`, never parses a
 * Playwright inventory listing, and never reads a package manifest, lock file, or generated
 * artifact itself.
 *
 * The phase never reads or writes website configuration: configuration lives only in the exp
 * service, and the exp `config.local.json` seed is validated by the Python phase.
 *
 * Setup still owns policy that no shared fact models: comparing the shared inventory against the
 * manifest-derived locked versions, and the Linux Playwright host-library probe and installation.
 *
 * Every attempted fact-changing mutation runs through {@link runReactMutation}, which invalidates
 * exactly `"react"` in a finalizer around the mutation so a failed or interrupted attempt can never
 * leave the shared session cache stale, and then re-inspects `"react"` immediately after an
 * `"executed"` disposition. Planned and declined actions never invalidate anything, and a
 * successful command is never treated as proof: each mutation asserts its own postcondition
 * against the refreshed facts. The Linux system-dependency action is deliberately excluded because
 * the shared fact contract does not model host libraries.
 *
 * The phase runs its commands through `Process` with the setup command defaults and reads the host
 * platform from `Environment`.
 */

import {Clock, Effect, PlatformError} from "effect";

import type {ReactFacts} from "../../../inspection/frontend.ts";
import type {PackageInventoryFacts} from "../../../inspection/packages.ts";
import type {InspectionOutcome} from "../../../inspection/types.ts";
import {Environment} from "../../../platform/Environment.ts";
import type {ProcessRequest} from "../../../platform/Process.ts";
import {SetupActionFailed, SetupPhaseFailed} from "../errors.ts";
import {commandFailureEvidence, phaseResult, runPhaseCommand, submitSetupAction, type PhaseCommandOutcome} from "../phase-support.ts";
import type {SetupActionScope, SetupContext, SetupPhaseDefinition, SetupPhaseResult, SetupRequirements} from "../types.ts";

/** Result of evaluating one policy-controlled `react` mutation and its immediate cache refresh. */
type ReactMutationOutcome =
  | Readonly<{disposition: "planned"}>
  | Readonly<{disposition: "declined"}>
  | Readonly<{disposition: "executed"; outcome: InspectionOutcome<ReactFacts>}>;

/** One completed setup step: either a terminal phase result, or refreshed `react` facts to continue with. */
type ReactStepOutcome = Readonly<{result: SetupPhaseResult}> | Readonly<{facts: ReactFacts}>;

/** Every failure a React phase step reports as evidence of one failed phase result. */
type ReactStepError = SetupActionFailed | SetupPhaseFailed | PlatformError.PlatformError;

/** A step of the phase. */
type ReactStep<A> = Effect.Effect<A, ReactStepError, SetupRequirements>;

interface PackagePolicy {
  readonly lockedVersions: ReadonlyMap<string, string>;
  readonly playwrightVersion: string;
}

interface InventoryComparison {
  readonly absent: readonly string[];
  readonly defects: readonly string[];
}

const LOCKED_PACKAGES = ["react", "react-dom", "next", "@clerk/nextjs", "@docusaurus/core", "@playwright/test", "playwright"] as const;
const WORKSPACE_LINKED_PACKAGE = "@arolariu/components";
const ROOT_DEPENDENCIES_ACTION = "workspace.root-dependencies";
const GENERATORS_ACTION = "workspace.generators";
const BROWSER_INSTALL_ACTION = "react.playwright.chromium.install";
const SYSTEM_DEPENDENCIES_ACTION = "react.playwright.system-dependencies.install";
const CHROMIUM_BROWSER_PREFIX = "chromium-";
const REACT_NEXT_ACTION = "Resolve the reported React setup failure, then rerun setup.";
/**
 * Bounded ceiling for the long-running Playwright installation mutations this phase owns.
 *
 * @remarks
 * Setup commands default to a probe-sized timeout, which is correct for the
 * `install-deps --dry-run` probe but would truncate a browser or host-library download. Both
 * installs therefore request this ceiling explicitly.
 */
const LONG_RUNNING_MUTATION_TIMEOUT_MS = 1_200_000;
const BROWSER_INSTALL_COMMAND: ProcessRequest = {
  command: "npx",
  args: ["--no-install", "playwright", "install", "chromium"],
};
const SYSTEM_DEPENDENCIES_PROBE: ProcessRequest = {
  command: "npx",
  args: ["--no-install", "playwright", "install-deps", "--dry-run", "chromium"],
};
const SYSTEM_DEPENDENCIES_INSTALL: ProcessRequest = {
  command: "npx",
  args: ["--no-install", "playwright", "install-deps", "chromium"],
};

/**
 * Reports whether the child actually ran to completion and produced its own exit code.
 *
 * @param outcome - Completed command outcome.
 * @returns Whether the outcome carries a child-reported exit code rather than a transport failure.
 */
function transportCompleted(outcome: Readonly<PhaseCommandOutcome>): boolean {
  return outcome.kind === "succeeded" || outcome.error._tag === "ProcessExited";
}

function failedResult(
  summary: string,
  evidence: readonly string[],
  nextActions: readonly string[] = [REACT_NEXT_ACTION],
): SetupPhaseResult {
  return {
    id: "react",
    status: "failed",
    summary,
    evidence,
    nextActions,
    durationMs: 0,
  };
}

/**
 * Converts a non-`"available"` inspection outcome into bounded, non-secret evidence.
 *
 * @param outcome - An inspection outcome that did not resolve a value.
 * @returns Zero or more bounded evidence lines; never raw command output.
 */
function outcomeEvidence(outcome: Readonly<InspectionOutcome<unknown>>): readonly string[] {
  if (outcome.kind === "unavailable") {
    return [outcome.reason];
  }
  if (outcome.kind === "invalid") {
    return [...outcome.issues];
  }
  return [];
}

/**
 * Runs one policy-controlled `react` mutation with cache-freshness guarantees.
 *
 * @remarks
 * The shared `"react"` fact is invalidated exactly once in a finalizer whenever the mutation was
 * actually attempted, so a failed or interrupted attempt can never leave a partially mutated
 * repository described by stale cached facts. A `"planned"` or `"declined"` action never attempts
 * the mutation and therefore never invalidates anything. After an `"executed"` disposition the
 * already-invalidated key is inspected exactly once, before any later action can execute or be
 * declined.
 *
 * @param context - The setup context, including the repository inspection session.
 * @param action - Action identity, scope, summary, and the mutation to attempt.
 * @returns The action disposition, plus the refreshed outcome when the mutation executed; fails
 * with {@link SetupActionFailed} when the action failed. An interruption propagates.
 */
function runReactMutation(
  context: SetupContext,
  action: Readonly<{
    id: string;
    scope: SetupActionScope;
    summary: string;
    mutate: Effect.Effect<void, SetupActionFailed | PlatformError.PlatformError, SetupRequirements>;
  }>,
): ReactStep<ReactMutationOutcome> {
  return Effect.gen(function* () {
    let attempted = false;
    const submitted = yield* submitSetupAction({
      id: action.id,
      scope: action.scope,
      summary: action.summary,
      execute: Effect.suspend(() => {
        attempted = true;
        return action.mutate;
      }),
    }).pipe(Effect.ensuring(Effect.suspend(() => (attempted ? context.inspection.invalidate("react") : Effect.void))));

    if (submitted.kind === "failed") {
      return yield* new SetupActionFailed({actionId: action.id, message: submitted.message});
    }
    if (submitted.kind === "planned" || submitted.kind === "declined") {
      return {disposition: submitted.kind};
    }
    return {disposition: "executed", outcome: yield* context.inspection.inspect("react")};
  });
}

/**
 * Selects the manifest-derived locked versions this phase enforces.
 *
 * @param context - Active setup context carrying the manifest-derived requirements.
 * @returns The locked version policy, including the single locked Playwright version.
 * @throws When a required root requirement is absent, blank, or internally inconsistent.
 */
function lockedPackagePolicy(context: SetupContext): PackagePolicy {
  const lockedVersions = new Map<string, string>();
  for (const name of LOCKED_PACKAGES) {
    const requirement = context.requirements.packages.get(name);
    if (requirement === undefined || requirement.version.trim() === "") {
      throw new Error(`Manifest-derived package requirement '${name}' is missing.`);
    }
    lockedVersions.set(name, requirement.version);
  }

  const playwrightVersion = lockedVersions.get("@playwright/test");
  const playwrightLibraryVersion = lockedVersions.get("playwright");
  if (playwrightVersion === undefined || playwrightLibraryVersion === undefined || playwrightVersion !== playwrightLibraryVersion) {
    throw new Error("The root playwright and @playwright/test requirements must exist and use the same version.");
  }
  return {lockedVersions, playwrightVersion};
}

function comparePackageInventory(policy: PackagePolicy, inventory: Readonly<PackageInventoryFacts>): InventoryComparison {
  const absent: string[] = [];
  const defects: string[] = [];

  for (const [name, expected] of policy.lockedVersions) {
    if (inventory.malformed.includes(name)) {
      defects.push(`Installed package metadata is malformed for '${name}'.`);
      continue;
    }
    const installed = inventory.installed[name];
    if (installed === undefined) {
      absent.push(name);
      continue;
    }
    if (installed.version !== expected) {
      defects.push(`Required package '${name}' expected ${expected}, but the installed inventory reported ${installed.version}.`);
    }
  }

  if (inventory.malformed.includes(WORKSPACE_LINKED_PACKAGE)) {
    defects.push(`Installed package metadata is malformed for '${WORKSPACE_LINKED_PACKAGE}'.`);
  } else {
    const linked = inventory.installed[WORKSPACE_LINKED_PACKAGE];
    if (linked === undefined) {
      absent.push(WORKSPACE_LINKED_PACKAGE);
    } else if (linked.workspaceRoot !== undefined) {
      defects.push(`Required package '${WORKSPACE_LINKED_PACKAGE}' must resolve to its published package, not local workspace source.`);
    }
  }

  return {absent, defects};
}

function requiredPackageCount(policy: PackagePolicy): number {
  return policy.lockedVersions.size + 1;
}

/**
 * Determines whether one generated-artifact issue reports absence a planned generator can repair.
 *
 * @param issue - One deterministic generated-artifact issue from the shared React facts.
 * @returns Whether setup can defer an absent generated artifact to its generator action.
 */
function isAbsentArtifactIssue(issue: string): boolean {
  return issue.endsWith(" is missing.") && !issue.startsWith("Category catalog ");
}

function chromiumEntryPresent(facts: Readonly<ReactFacts>): boolean {
  return facts.playwright.browsers.some((browser) => browser.startsWith(CHROMIUM_BROWSER_PREFIX));
}

function playwrightReadinessIssues(facts: Readonly<ReactFacts>, lockedVersion: string): readonly string[] {
  return [
    ...(facts.playwright.version === lockedVersion
      ? []
      : [
          `The installed Playwright browser inventory reports version ${facts.playwright.version ?? "none"} instead of the locked ${lockedVersion}.`,
        ]),
    ...(chromiumEntryPresent(facts) ? [] : [`The installed Playwright browser inventory has no Chromium browser entry.`]),
  ];
}

/**
 * Probes and, with consent, installs the Linux host libraries Playwright Chromium requires.
 *
 * @remarks
 * Retained as setup-owned behavior because the shared frontend fact contract deliberately models
 * only the installed browser inventory, never host system libraries. This action therefore never
 * invalidates the shared `"react"` fact: it cannot change any observation that fact carries.
 *
 * @param context - The setup context.
 * @param evidence - Mutable accumulator of human-readable phase evidence.
 * @param plannedActions - Mutable accumulator of dry-run-planned action identifiers.
 * @returns The step; fails when the probe is inconclusive, the required action is declined, or the
 * install fails.
 */
function ensureLinuxDependencies(context: SetupContext, evidence: string[], plannedActions: string[]): ReactStep<void> {
  return Effect.gen(function* () {
    const initialProbe = yield* runPhaseCommand(context, SYSTEM_DEPENDENCIES_PROBE, {cwd: context.paths.root});
    if (!transportCompleted(initialProbe)) {
      return yield* new SetupActionFailed({
        actionId: SYSTEM_DEPENDENCIES_ACTION,
        message: ["Playwright Linux dependency probe was inconclusive.", ...commandFailureEvidence(initialProbe)].join("\n"),
      });
    }
    if (initialProbe.kind === "succeeded") {
      evidence.push("Playwright Chromium Linux system dependencies are ready.");
      return;
    }

    const submitted = yield* submitSetupAction({
      id: SYSTEM_DEPENDENCIES_ACTION,
      scope: "system",
      summary: "Install Playwright Chromium Linux system dependencies.",
      execute: Effect.gen(function* () {
        const installation = yield* runPhaseCommand(context, SYSTEM_DEPENDENCIES_INSTALL, {
          cwd: context.paths.root,
          output: "tee",
          timeoutMs: LONG_RUNNING_MUTATION_TIMEOUT_MS,
        });
        if (installation.kind !== "succeeded") {
          return yield* new SetupActionFailed({
            actionId: SYSTEM_DEPENDENCIES_ACTION,
            message: ["Playwright Linux dependency installation failed.", ...commandFailureEvidence(installation)].join("\n"),
          });
        }
      }),
    });
    if (submitted.kind === "failed") {
      return yield* new SetupActionFailed({actionId: SYSTEM_DEPENDENCIES_ACTION, message: submitted.message});
    }
    if (submitted.kind === "declined") {
      return yield* new SetupActionFailed({
        actionId: SYSTEM_DEPENDENCIES_ACTION,
        message: `Required action '${SYSTEM_DEPENDENCIES_ACTION}' was declined after the dependency probe failed.`,
      });
    }
    if (submitted.kind === "planned") {
      plannedActions.push(SYSTEM_DEPENDENCIES_ACTION);
      evidence.push(`Planned action: ${SYSTEM_DEPENDENCIES_ACTION}`);
      return;
    }

    const verifiedProbe = yield* runPhaseCommand(context, SYSTEM_DEPENDENCIES_PROBE, {cwd: context.paths.root});
    if (verifiedProbe.kind !== "succeeded") {
      return yield* new SetupActionFailed({
        actionId: SYSTEM_DEPENDENCIES_ACTION,
        message: ["Playwright Linux dependencies remain unavailable after installation.", ...commandFailureEvidence(verifiedProbe)].join(
          "\n",
        ),
      });
    }
    evidence.push(`Executed and verified action: ${SYSTEM_DEPENDENCIES_ACTION}`);
  });
}

/**
 * Ensures the locked Playwright Chromium browser is installed, verified from refreshed facts.
 *
 * @param context - The setup context.
 * @param lockedVersion - Manifest-derived locked Playwright version.
 * @param facts - The newest verified `react` facts.
 * @param evidence - Mutable accumulator of human-readable phase evidence.
 * @param plannedActions - Mutable accumulator of dry-run-planned action identifiers.
 * @returns Either a terminal phase result, or the facts to continue with.
 */
function preparePlaywright(
  context: SetupContext,
  lockedVersion: string,
  facts: Readonly<ReactFacts>,
  evidence: string[],
  plannedActions: string[],
): ReactStep<ReactStepOutcome> {
  return Effect.gen(function* () {
    const readinessIssues = playwrightReadinessIssues(facts, lockedVersion);

    const {platform} = yield* Environment;
    if (platform === "linux") {
      yield* ensureLinuxDependencies(context, evidence, plannedActions);
    }

    if (readinessIssues.length === 0) {
      evidence.push(`Playwright Chromium is installed for locked version ${lockedVersion}.`);
      return {facts};
    }
    evidence.push(...readinessIssues);

    const mutation = yield* runReactMutation(context, {
      id: BROWSER_INSTALL_ACTION,
      scope: "repository",
      summary: "Install the locked Playwright Chromium browser.",
      mutate: Effect.gen(function* () {
        const installation = yield* runPhaseCommand(context, BROWSER_INSTALL_COMMAND, {
          cwd: context.paths.root,
          output: "tee",
          timeoutMs: LONG_RUNNING_MUTATION_TIMEOUT_MS,
        });
        if (installation.kind !== "succeeded") {
          return yield* new SetupActionFailed({
            actionId: BROWSER_INSTALL_ACTION,
            message: ["Playwright Chromium installation failed.", ...commandFailureEvidence(installation)].join("\n"),
          });
        }
      }),
    });
    if (mutation.disposition === "declined") {
      return {
        result: failedResult(
          "Required Playwright Chromium installation was declined.",
          [...evidence, `Declined action: ${BROWSER_INSTALL_ACTION}`],
          [`Allow required action '${BROWSER_INSTALL_ACTION}', then rerun setup.`],
        ),
      };
    }
    if (mutation.disposition === "planned") {
      plannedActions.push(BROWSER_INSTALL_ACTION);
      evidence.push(`Planned action: ${BROWSER_INSTALL_ACTION}`);
      return {facts};
    }

    // A successful installation command is never sufficient proof of readiness: Chromium is only
    // ready once refreshed, invalidated facts report the locked version and a Chromium entry.
    const refreshed = mutation.outcome;
    if (refreshed.kind !== "available") {
      return {
        result: failedResult(
          "The Playwright browser inventory could not be verified after installation.",
          [...evidence, `Failed postcondition for action: ${BROWSER_INSTALL_ACTION}`, ...outcomeEvidence(refreshed)],
          [`Resolve and rerun required action '${BROWSER_INSTALL_ACTION}'.`],
        ),
      };
    }
    const remainingIssues = playwrightReadinessIssues(refreshed.value, lockedVersion);
    if (remainingIssues.length > 0) {
      return {
        result: failedResult(
          "The locked Playwright Chromium browser remains unavailable after installation.",
          [...evidence, `Failed postcondition for action: ${BROWSER_INSTALL_ACTION}`, ...remainingIssues],
          [`Resolve and rerun required action '${BROWSER_INSTALL_ACTION}'.`],
        ),
      };
    }
    evidence.push(`Executed and verified action: ${BROWSER_INSTALL_ACTION}`);
    return {facts: refreshed.value};
  });
}

/**
 * Plans, but never verifies, React postconditions when the shared inventory proves a fresh checkout.
 *
 * @remarks
 * Reached only when the available shared inventory reports every required package absent and the
 * `"react"` fact is `"unavailable"` during a dry-run: the already-planned
 * `workspace.root-dependencies` action is what creates the missing state, and no repository
 * mutation happens on this path. An `"invalid"` React fact is a defect, never a deferral.
 *
 * @param context - The setup context.
 * @param evidence - Mutable accumulator of human-readable phase evidence.
 * @returns The deferred, dry-run-only phase result.
 */
function planFreshCheckoutDryRun(context: SetupContext, evidence: string[]): ReactStep<SetupPhaseResult> {
  return Effect.gen(function* () {
    const browser = yield* runReactMutation(context, {
      id: BROWSER_INSTALL_ACTION,
      scope: "repository",
      summary: "Install the locked Playwright Chromium browser after root dependencies are restored.",
      mutate: Effect.fail(
        new SetupActionFailed({
          actionId: BROWSER_INSTALL_ACTION,
          message: "A fresh-checkout dry-run must not execute deferred Playwright installation.",
        }),
      ),
    });
    if (browser.disposition === "declined") {
      return yield* new SetupActionFailed({
        actionId: BROWSER_INSTALL_ACTION,
        message: `Required action '${BROWSER_INSTALL_ACTION}' was declined.`,
      });
    }

    evidence.push(
      `Deferred every shared React package, registry dependency, generated artifact, and Playwright postcondition to the planned ${ROOT_DEPENDENCIES_ACTION} action.`,
    );
    if (browser.disposition === "planned") {
      evidence.push(`Planned action: ${BROWSER_INSTALL_ACTION}`);
    }
    return {
      id: "react",
      status: "skipped",
      summary: "React package and Playwright postconditions are deferred by fresh-checkout dry-run.",
      evidence,
      nextActions: [],
      durationMs: 0,
    };
  });
}

/**
 * Prepares the React workspace up to the phase result, without its duration.
 *
 * @param context - The setup context.
 * @param evidence - Mutable accumulator of human-readable phase evidence.
 * @returns The phase result (its duration is replaced); fails with the failure a step reported.
 */
function prepareReact(context: SetupContext, evidence: string[]): ReactStep<Omit<SetupPhaseResult, "durationMs">> {
  return Effect.gen(function* () {
    const plannedActions: string[] = [];
    const policy = yield* Effect.try({
      try: () => lockedPackagePolicy(context),
      catch: (error) => new SetupPhaseFailed({phaseId: "react", message: error instanceof Error ? error.message : String(error)}),
    });

    const packagesOutcome = yield* context.inspection.inspect("packages");
    if (packagesOutcome.kind !== "available") {
      return failedResult("The shared installed-package inventory could not be inspected.", [
        ...evidence,
        ...outcomeEvidence(packagesOutcome),
      ]);
    }
    const comparison = comparePackageInventory(policy, packagesOutcome.value);
    const freshCheckout = context.options.dryRun && comparison.absent.length === requiredPackageCount(policy);

    const reactOutcome = yield* context.inspection.inspect("react");
    if (reactOutcome.kind !== "available") {
      if (freshCheckout && reactOutcome.kind === "unavailable") {
        return yield* planFreshCheckoutDryRun(context, evidence);
      }
      return failedResult("The shared React workspace facts could not be inspected.", [...evidence, ...outcomeEvidence(reactOutcome)]);
    }
    const facts = reactOutcome.value;

    if (comparison.defects.length > 0) {
      return failedResult("The installed React workspace packages do not satisfy their locked requirements.", [
        ...evidence,
        ...comparison.defects,
      ]);
    }
    const deferredPackages = comparison.absent.length > 0;
    if (deferredPackages) {
      if (!context.options.dryRun) {
        return failedResult(
          "Required React workspace packages are not installed.",
          [...evidence, `Absent required package(s): ${comparison.absent.join(", ")}.`],
          [`Complete ${ROOT_DEPENDENCIES_ACTION}, then rerun setup.`],
        );
      }
      evidence.push(
        `Deferred absent required package(s) and the ${WORKSPACE_LINKED_PACKAGE} registry dependency to the planned ${ROOT_DEPENDENCIES_ACTION} action: ${comparison.absent.join(", ")}.`,
      );
    } else {
      if (facts.workspaceLinkIssues.length > 0) {
        return failedResult("The website does not consume the published component package.", [...evidence, ...facts.workspaceLinkIssues]);
      }
      evidence.push(
        `Verified ${requiredPackageCount(policy)} locked React workspace package(s) and the ${WORKSPACE_LINKED_PACKAGE} registry dependency from shared facts.`,
      );
    }

    const contractIssues = [...facts.i18nIssues, ...facts.frameworkIssues];
    if (contractIssues.length > 0) {
      return failedResult("The website i18n or framework configuration contracts are invalid.", [...evidence, ...contractIssues]);
    }
    evidence.push("Verified the website message dictionary and framework configuration contracts.");

    const absentArtifacts = facts.artifactIssues.filter(isAbsentArtifactIssue);
    const invalidArtifacts = facts.artifactIssues.filter((issue) => !isAbsentArtifactIssue(issue));
    if (invalidArtifacts.length > 0) {
      return failedResult("The generated website artifacts are invalid.", [...evidence, ...invalidArtifacts]);
    }
    const deferredArtifacts = absentArtifacts.length > 0;
    if (deferredArtifacts) {
      if (!context.options.dryRun) {
        return failedResult(
          "The generated website artifacts are incomplete.",
          [...evidence, ...absentArtifacts],
          [`Complete ${GENERATORS_ACTION}, then rerun setup.`],
        );
      }
      evidence.push(
        `Deferred ${absentArtifacts.length} absent generated artifact postcondition(s) to the planned ${GENERATORS_ACTION} action.`,
      );
    } else {
      evidence.push("Verified every website category catalog, license, and locale input.");
    }

    const playwright = yield* preparePlaywright(context, policy.playwrightVersion, facts, evidence, plannedActions);
    if ("result" in playwright) {
      return playwright.result;
    }

    if (plannedActions.length > 0 || deferredArtifacts || deferredPackages) {
      return {
        id: "react",
        status: "skipped",
        summary: "React workspace preparation actions and postconditions are planned by dry-run.",
        evidence,
        nextActions: [],
      };
    }

    return {
      id: "react",
      status: "succeeded",
      summary: "React packages, generated artifacts, and Playwright Chromium are ready.",
      evidence,
      nextActions: [],
    };
  });
}

/**
 * Runs the React phase: a failed step becomes one failed result; an interruption propagates.
 *
 * @param context - The setup context.
 * @returns The phase result.
 */
function runReactSetup(context: SetupContext): Effect.Effect<SetupPhaseResult, never, SetupRequirements> {
  return Effect.gen(function* () {
    const startedAt = yield* Clock.currentTimeMillis;
    const evidence: string[] = [];
    const outcome = yield* Effect.result(prepareReact(context, evidence));
    if (outcome._tag === "Success") {
      const {durationMs: _durationMs, ...result} = outcome.success as SetupPhaseResult;
      return yield* phaseResult(startedAt, result);
    }
    return yield* phaseResult(startedAt, {
      id: "react",
      status: "failed",
      summary: "The required React workspace preparation phase failed.",
      evidence: [...evidence, outcome.failure.message],
      nextActions: [REACT_NEXT_ACTION],
    });
  }).pipe(Effect.withSpan("setup.react"));
}

/**
 * Creates the React setup phase.
 *
 * @remarks
 * The phase accepts no host or filesystem boundary: the platform, processes, and the clock all
 * come from the invocation services, so a test replaces them through its layer rather than on this
 * factory.
 *
 * @returns The required React setup phase definition.
 */
export function createReactSetupPhase(): SetupPhaseDefinition {
  return {
    id: "react",
    title: "React workspace",
    required: true,
    dependsOn: [ROOT_DEPENDENCIES_ACTION, GENERATORS_ACTION],
    run: (context) => runReactSetup(context),
  };
}

/** Required phase that prepares React workspaces and Playwright. */
export const reactSetupPhase: SetupPhaseDefinition = createReactSetupPhase();
