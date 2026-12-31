import {describe, expect, it} from "vitest";

import {assertPublicBuildEnvironment} from "./publicBuildEnvironment";

const completeEnvironment = {
  SITE_ENV: "DEVELOPMENT",
  SITE_URL: "https://localhost:3000",
  SITE_NAME: "dev.arolariu.ro",
};

describe("assertPublicBuildEnvironment", () => {
  it("assertPublicBuildEnvironment_withAllValues_doesNotThrow", () => {
    // Act & Assert
    expect(() => assertPublicBuildEnvironment(completeEnvironment)).not.toThrow();
  });

  it("assertPublicBuildEnvironment_withMissingSiteUrl_throwsNamingIt", () => {
    // Arrange
    const {SITE_URL: _omitted, ...environment} = completeEnvironment;

    // Act & Assert
    expect(() => assertPublicBuildEnvironment(environment)).toThrow(/SITE_URL/u);
  });

  it("assertPublicBuildEnvironment_withBlankValue_treatsItAsMissing", () => {
    // Act & Assert
    expect(() => assertPublicBuildEnvironment({...completeEnvironment, SITE_NAME: "   "})).toThrow(/SITE_NAME/u);
  });

  it("assertPublicBuildEnvironment_withSeveralMissing_namesEachOfThem", () => {
    // Act
    const failure = (() => {
      try {
        assertPublicBuildEnvironment({});
        return undefined;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    })();

    // Assert
    expect(failure).toContain("SITE_ENV");
    expect(failure).toContain("SITE_URL");
    expect(failure).toContain("SITE_NAME");
  });

  it("assertPublicBuildEnvironment_whenFailing_pointsAtTheExpLauncher", () => {
    // Act & Assert
    expect(() => assertPublicBuildEnvironment({})).toThrow(/exp run/u);
  });
});
