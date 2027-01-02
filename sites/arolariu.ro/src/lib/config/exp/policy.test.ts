/**
 * @fileoverview Unit tests for the exp circuit breaker and retry delay policy.
 * @module sites/arolariu.ro/src/lib/config/exp/policy.test
 */

import {describe, expect, it, vi} from "vitest";

import {createCircuitBreaker, jitteredDelayMs} from "./policy";

describe("createCircuitBreaker", () => {
  it("follows the current Date.now when no clock is injected, even when it is replaced after creation", () => {
    // Arrange: the breaker exists before the clock is replaced, as a module-level breaker does under fake timers.
    const breaker = createCircuitBreaker(30_000);
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    breaker.trip();

    // Act
    now.mockReturnValue(1000 + 30_001);

    // Assert
    expect(breaker.isOpen()).toBe(false);
    now.mockRestore();
  });

  it("starts closed", () => {
    expect(createCircuitBreaker(30_000, () => 0).isOpen()).toBe(false);
  });

  it("opens when tripped and stays open until the cooldown has fully passed", () => {
    let now = 1000;
    const breaker = createCircuitBreaker(30_000, () => now);

    breaker.trip();
    expect(breaker.isOpen()).toBe(true);

    now += 30_000;
    expect(breaker.isOpen()).toBe(true);

    now += 1;
    expect(breaker.isOpen()).toBe(false);
  });

  it("stays closed after the cooldown until it is tripped again", () => {
    let now = 0;
    const breaker = createCircuitBreaker(10, () => now);
    breaker.trip();
    now = 100;
    expect(breaker.isOpen()).toBe(false);

    now = 200;
    expect(breaker.isOpen()).toBe(false);

    breaker.trip();
    expect(breaker.isOpen()).toBe(true);
  });

  it("re-arms the cooldown from the latest trip", () => {
    let now = 0;
    const breaker = createCircuitBreaker(100, () => now);
    breaker.trip();
    now = 90;
    breaker.trip();

    now = 150;
    expect(breaker.isOpen()).toBe(true);

    now = 191;
    expect(breaker.isOpen()).toBe(false);
  });
});

describe("jitteredDelayMs", () => {
  it("doubles the delay for each attempt at the midpoint of the jitter range", () => {
    const middle = (): number => 0.5;

    expect([1, 2, 3, 4].map((attempt) => jitteredDelayMs(1000, attempt, middle))).toEqual([1000, 2000, 4000, 8000]);
  });

  it("varies by plus or minus a quarter around the exponential delay", () => {
    expect(jitteredDelayMs(1000, 1, () => 0)).toBe(750);
    expect(jitteredDelayMs(1000, 1, () => 1)).toBe(1250);
    expect(jitteredDelayMs(1000, 3, () => 0)).toBe(3000);
    expect(jitteredDelayMs(1000, 3, () => 1)).toBe(5000);
  });

  it("returns a whole number of milliseconds", () => {
    expect(Number.isInteger(jitteredDelayMs(333, 2, () => 0.123))).toBe(true);
  });

  it("stays inside the range with the default random source", () => {
    for (let index = 0; index < 50; index += 1) {
      const delay = jitteredDelayMs(1000, 2);
      expect(delay).toBeGreaterThanOrEqual(1500);
      expect(delay).toBeLessThanOrEqual(2500);
    }
  });
});
