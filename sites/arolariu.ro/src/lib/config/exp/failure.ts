/**
 * @fileoverview Classifies exp failures and describes them without disclosing provider messages.
 *
 * @module sites/arolariu.ro/src/lib/config/exp/failure
 */

/** Whether a value is a plain object, as opposed to null, an array, or a primitive. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Error names and codes that are safe to report. Anything else, including provider messages, may carry a credential,
 * a connection string, or a hostname, so it is never echoed.
 */
const SAFE_FAILURE_IDENTIFIERS = new Set([
  "Error",
  "TypeError",
  "ReferenceError",
  "AbortError",
  "TimeoutError",
  "RestError",
  "AggregateAuthenticationError",
  "AuthenticationError",
  "AuthenticationRequiredError",
  "CredentialUnavailableError",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "CERT_HAS_EXPIRED",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_SOCKET",
  "ERR_MODULE_NOT_FOUND",
  "MODULE_NOT_FOUND",
]);

/**
 * Describes a failure as a comma-separated list of allow-listed identifiers.
 *
 * @remarks
 * Walks `cause` and aggregate `errors`, bounded to eight failures, so a DNS code nested inside a fetch error is still
 * found. Unknown names and codes are dropped; the result is `unknown` when nothing is recognized.
 *
 * @param failure - Anything that was thrown or rejected.
 * @returns A string that is safe to put in an error message or a log.
 */
export function describeConfigurationFailure(failure: unknown): string {
  const failures: unknown[] = [failure];
  const identifiers = new Set<string>();
  for (let index = 0; index < failures.length && index < 8; index += 1) {
    const current = failures[index];
    const {name, code, statusCode, cause, errors} = isRecord(current) ? current : {};
    [name, code]
      .filter((value): value is string => typeof value === "string")
      .filter((value) => SAFE_FAILURE_IDENTIFIERS.has(value))
      .forEach((value) => identifiers.add(value));
    if (typeof statusCode === "number" && Number.isSafeInteger(statusCode) && statusCode >= 100 && statusCode <= 599) {
      identifiers.add(`status=${statusCode}`);
    }
    if (cause) failures.push(cause);
    if (Array.isArray(errors)) failures.push(...errors.slice(0, 5));
  }
  return [...identifiers].join(",") || "unknown";
}

/** The longest configuration key name that is quoted in a message or log. */
const MAX_KEY_NAME_LENGTH = 128;

/**
 * Names a configuration key that came from a response, or a placeholder when it does not look like one.
 *
 * @remarks
 * A response body is not trusted to choose what a log line says, so a name is quoted only when it is a plain key name
 * (letters, digits, `:`, `_`, `.`, `-`), which rules out log-control characters and markup. The API applies the same rule.
 *
 * @param name - A key name taken from a response.
 * @returns The name, or `<unsafe key name>`.
 */
export function describeKeyName(name: string): string {
  return name.length > 0 && name.length <= MAX_KEY_NAME_LENGTH && /^[\w:.-]+$/u.test(name) ? name : "<unsafe key name>";
}

/** Client errors that describe the whole exchange (credentials, timeout, throttling) rather than one key. */
const EXCHANGE_WIDE_CLIENT_STATUSES: ReadonlySet<number> = new Set([401, 403, 408, 425, 429]);

/**
 * Whether an HTTP status from exp says something about every key rather than the one that was requested.
 *
 * @param status - The response status.
 * @returns True for credential, timeout, and throttling statuses.
 */
export function isExchangeWideStatus(status: number): boolean {
  return EXCHANGE_WIDE_CLIENT_STATUSES.has(status);
}

/**
 * A read that says nothing new about exp's health, so it must not (re)arm the circuit: one refused without a request
 * because the circuit is already open, or one exp answered about only the requested key (for example an unknown name).
 */
export class ExpReadRefusedError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "ExpReadRefusedError";
  }
}
