/**
 * @fileoverview Unit tests for exp failure classification and safe failure descriptions.
 * @module sites/arolariu.ro/src/lib/config/exp/failure.test
 */

import {describe, expect, it} from "vitest";

import {describeConfigurationFailure, ExpReadRefusedError, isExchangeWideStatus, isRecord} from "./failure";

describe("isRecord", () => {
  it.each([
    [{}, true],
    [{a: 1}, true],
    [[], false],
    [null, false],
    ["text", false],
    [42, false],
    [undefined, false],
  ])("classifies %j as %s", (value, expected) => {
    expect(isRecord(value)).toBe(expected);
  });
});

describe("describeConfigurationFailure", () => {
  it("reports an allow-listed error name and code", () => {
    const failure = Object.assign(new TypeError("private detail"), {code: "ECONNREFUSED"});

    expect(describeConfigurationFailure(failure)).toBe("TypeError,ECONNREFUSED");
  });

  it("never echoes a name, code, or message the allow-list does not contain", () => {
    const failure = Object.assign(new Error("secret-connection-string"), {name: "CustomSecretError", code: "PRIVATE"});

    expect(describeConfigurationFailure(failure)).toBe("unknown");
  });

  it("follows the cause chain and aggregate errors to find the transport code", () => {
    const nested = {name: "Error", cause: {code: "ENOTFOUND"}, errors: [{name: "AuthenticationError"}]};

    expect(describeConfigurationFailure(nested)).toBe("Error,ENOTFOUND,AuthenticationError");
  });

  it("reports a status code only when it is a sane HTTP status", () => {
    expect(describeConfigurationFailure({statusCode: 503})).toBe("status=503");
    expect(describeConfigurationFailure({statusCode: 99_999})).toBe("unknown");
  });

  it.each([null, "a thrown string", 42, undefined])("answers unknown for the non-error %j", (failure) => {
    expect(describeConfigurationFailure(failure)).toBe("unknown");
  });

  it("stops following a cause chain after eight failures", () => {
    const chain = Array.from({length: 20}).reduce<Record<string, unknown>>((inner) => ({name: "Error", cause: inner}), {code: "ETIMEDOUT"});

    expect(describeConfigurationFailure(chain)).toBe("Error");
  });
});

describe("isExchangeWideStatus", () => {
  it.each([401, 403, 408, 425, 429])("treats %i as affecting every key", (status) => {
    expect(isExchangeWideStatus(status)).toBe(true);
  });

  it.each([400, 404, 422])("treats %i as about one key only", (status) => {
    expect(isExchangeWideStatus(status)).toBe(false);
  });
});

describe("ExpReadRefusedError", () => {
  it("is an Error carrying a stable name, so callers can tell it from an exp outage", () => {
    const error = new ExpReadRefusedError("refused");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ExpReadRefusedError");
    expect(error.message).toBe("refused");
  });
});
