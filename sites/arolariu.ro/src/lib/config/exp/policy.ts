/**
 * @fileoverview Circuit breaker and retry delay policy for reads from exp.
 *
 * @module sites/arolariu.ro/src/lib/config/exp/policy
 */

/** A cooldown that opens after a failed read so a struggling exp is not hammered. */
export type CircuitBreaker = Readonly<{
  /** Whether reads should currently be skipped. Closes itself once the cooldown has fully passed. */
  isOpen(): boolean;
  /** Opens the circuit, or restarts its cooldown when it is already open. */
  trip(): void;
}>;

/**
 * Creates a circuit breaker.
 *
 * @param resetMs - How long the circuit stays open after the latest trip.
 * @param now - Clock in milliseconds; injectable for tests.
 * @returns A closed circuit breaker.
 */
export function createCircuitBreaker(resetMs: number, now: () => number = () => Date.now()): CircuitBreaker {
  let open = false;
  let openedAt = 0;

  return {
    isOpen(): boolean {
      if (!open) return false;
      if (now() - openedAt > resetMs) {
        open = false;
        return false;
      }
      return true;
    },
    trip(): void {
      open = true;
      openedAt = now();
    },
  };
}

/**
 * Computes the wait before a retry: exponential in the attempt number, with up to 25 % jitter either way so clients
 * that failed together do not retry together.
 *
 * @param baseMs - The delay before the first retry, before jitter.
 * @param attempt - The attempt that just failed, starting at 1.
 * @param random - Random source in [0, 1); injectable for tests.
 * @returns The delay in whole milliseconds.
 */
export function jitteredDelayMs(baseMs: number, attempt: number, random: () => number = Math.random): number {
  const exponential = baseMs * 2 ** (attempt - 1);
  return Math.round(exponential * (1 + 0.25 * (2 * random() - 1)));
}
