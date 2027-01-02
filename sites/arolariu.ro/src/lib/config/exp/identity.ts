/**
 * @fileoverview The website's identity when it talks to the exp configuration service.
 *
 * The identity is attribution only: exp records it in logs, health, and the admin page, and never uses it to decide what
 * a caller may read.
 *
 * @module sites/arolariu.ro/src/lib/config/exp/identity
 */

import {randomBytes} from "node:crypto";
import {hostname} from "node:os";

/** Who the website tells exp it is. */
export type ExpClientIdentity = Readonly<{
  /** Logical client name; low cardinality, so exp can use it as a metric label. */
  name: string;
  /** The build that is running: the commit when known, `dev` otherwise. */
  version: string;
  /** This process: host name plus a short nonce that stays stable for the life of the process. */
  instance: string;
}>;

const MAX_HEADER_VALUE_LENGTH = 64;

/** The nonce lives on `globalThis` so every bundle layer in one process reports the same instance. */
const INSTANCE_NONCE_KEY = Symbol.for("arolariu.ro.config.expInstanceNonce");

function instanceNonce(): string {
  const host = globalThis as {[INSTANCE_NONCE_KEY]?: string};
  const existing = host[INSTANCE_NONCE_KEY];
  if (existing !== undefined) return existing;
  const created = randomBytes(4).toString("hex");
  host[INSTANCE_NONCE_KEY] = created;
  return created;
}

/** Keeps visible ASCII only and bounds the length, so a header value cannot inject a line into exp's logs. */
function sanitizeHeaderValue(value: string): string {
  // eslint-disable-next-line no-control-regex -- intentionally removes control characters and anything outside printable ASCII
  return value
    .replaceAll(/[^\u0020-\u007E]/gu, "")
    .trim()
    .slice(0, MAX_HEADER_VALUE_LENGTH);
}

/**
 * Resolves the identity this process sends to exp.
 *
 * @param env - The environment to read; pass `process.env` in production code.
 * @returns The identity; its instance nonce is created once per process.
 */
export function resolveExpIdentity(env: Readonly<Record<string, string | undefined>>): ExpClientIdentity {
  const version = sanitizeHeaderValue(env["COMMIT_SHA"] ?? "") || "dev";
  const nonce = instanceNonce();
  const host =
    hostname()
      .replaceAll(/[^A-Za-z0-9._-]/gu, "-")
      .slice(0, MAX_HEADER_VALUE_LENGTH - nonce.length - 1) || "host";

  return {name: "website-server", version, instance: `${host}-${nonce}`};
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
