// eslint-disable-next-line n/no-extraneous-import -- server-only is a Next.js build-time marker
import "server-only";

import {Resend} from "resend";

import {fetchResendApiKey} from "@/lib/config/configProxy";

/**
 * @fileoverview Process-wide Resend client that follows the live API key.
 * @module lib/email/resendClient
 *
 * @remarks
 * The Resend SDK constructor is cheap, and {@link fetchResendApiKey} answers from the in-memory exp snapshot, so the key
 * is read on every call and compared with the one the cached client was built from. Caching the client alone would keep
 * sending with a key that had been rotated, or blanked to switch delivery off, in exp.
 *
 * In Next.js App Router with the Node.js runtime (which this app uses everywhere — see `instrumentation.server.ts`),
 * module state persists across requests served by the same warm function instance, so the cached client is reused until
 * the key changes.
 */

let cached: {readonly apiKey: string; readonly client: Resend} | null = null;

/**
 * Get the Resend client for the current exp API key, constructing a new one when the key has changed.
 *
 * @returns The shared {@link Resend} instance for the current key.
 * @throws If the exp `Communication:Email:ApiKey` value is blank, which means email delivery is switched off.
 *
 * @example
 * ```ts
 * const resend = await getResendClient();
 * await resend.emails.send({...});
 * ```
 */
export async function getResendClient(): Promise<Resend> {
  const apiKey = await fetchResendApiKey();
  if (!apiKey.trim()) {
    cached = null;
    throw new Error("Resend API key not configured");
  }

  // Detecting a rotation is a plain equality check on a value this process already holds; nothing is authenticated by it.
  // eslint-disable-next-line security/detect-possible-timing-attacks -- not a credential check, so timing reveals nothing
  if (cached?.apiKey !== apiKey) cached = {apiKey, client: new Resend(apiKey)};
  return cached.client;
}

/**
 * Test-only: clear the cached client.
 *
 * Production code MUST NOT call this — the cache already follows the live key.
 *
 * @internal
 */
export function __resetResendClient(): void {
  cached = null;
}
