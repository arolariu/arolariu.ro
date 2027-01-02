/**
 * @fileoverview The identity the build launcher reports to exp.
 * @module scripts/commands/exp/identity
 *
 * @remarks
 * Attribution only: exp records the client, version, and instance in its logs, health, and admin page, and never uses them to
 * decide what a caller may read. The instance names the GitHub run in CI, or the machine otherwise, plus a nonce so two
 * launches on one machine stay distinguishable. Values are printable ASCII and at most 64 characters, so an environment
 * variable cannot inject a line into exp's logs.
 */

import packageJson from "../../../package.json" with {type: "json"};

/** Who the launcher tells exp it is. */
export type ExpClientIdentity = Readonly<{
  /** Logical client name; low cardinality, so exp can use it as a metric label. */
  name: string;
  /** The launcher's package version. */
  version: string;
  /** The run or machine, plus a nonce. */
  instance: string;
}>;

const MAX_HEADER_VALUE_LENGTH = 64;

function sanitize(value: string): string {
  return value
    .replaceAll(/[^\u0020-\u007E]/gu, "")
    .trim()
    .slice(0, MAX_HEADER_VALUE_LENGTH);
}

/**
 * Resolves the launcher's identity.
 *
 * @param variables - The invocation environment variables.
 * @param nonce - A short random string that tells this launch from another on the same machine.
 * @returns The identity to report.
 */
export function resolveLauncherIdentity(variables: Readonly<Record<string, string | undefined>>, nonce: string): ExpClientIdentity {
  const runId = variables["GITHUB_RUN_ID"]?.trim();
  const origin = runId
    ? `gh-${runId}-${variables["GITHUB_RUN_ATTEMPT"]?.trim() || "1"}`
    : variables["COMPUTERNAME"]?.trim() || variables["HOSTNAME"]?.trim() || "local";

  const safeNonce = sanitize(nonce);
  // The origin gives way to the nonce, never the other way round, so two launches on one machine stay distinguishable.
  const safeOrigin = sanitize(origin).slice(0, MAX_HEADER_VALUE_LENGTH - safeNonce.length - 1) || "local";

  return {name: "website-build", version: sanitize(packageJson.version) || "dev", instance: `${safeOrigin}-${safeNonce}`};
}

/**
 * Builds the attribution headers for one request to exp.
 *
 * @param identity - The identity to report.
 * @param requestId - A correlation id for this request.
 * @returns The headers to send with the request.
 */
export function expIdentityHeaders(identity: ExpClientIdentity, requestId: string): Record<string, string> {
  return {
    "X-Exp-Client": identity.name,
    "X-Exp-Version": identity.version,
    "X-Exp-Instance": identity.instance,
    "User-Agent": `${identity.name}/${identity.version}`,
    "X-Request-Id": requestId,
  };
}
