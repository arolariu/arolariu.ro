import {describe, expect, it} from "vitest";

import {assertPublicBuildEnvironment, readPublicBuildEnvironment} from "./publicBuildEnvironment";

const completeEnvironment = {
  SITE_ENV: "DEVELOPMENT",
  SITE_URL: "https://localhost:3000",
  SITE_NAME: "dev.arolariu.ro",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_exp",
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

  it("assertPublicBuildEnvironment_withMissingClerkPublishableKey_throwsNamingIt", () => {
    // Arrange
    const {NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: _omitted, ...environment} = completeEnvironment;

    // Act & Assert
    expect(() => assertPublicBuildEnvironment(environment)).toThrow(/NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY/u);
  });

  it("assertPublicBuildEnvironment_withAKeyThatIsNotPublishable_rejectsItWithoutEchoingIt", () => {
    // Arrange: a secret key pasted into the public variable must never be inlined into the bundle.
    const environment = {...completeEnvironment, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "sk_test_must_not_leak"};

    // Act
    const failure = (() => {
      try {
        assertPublicBuildEnvironment(environment);
        return undefined;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    })();

    // Assert
    expect(failure).toContain("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY");
    expect(failure).not.toContain("must_not_leak");
  });

  it("assertPublicBuildEnvironment_withAnUnknownSiteEnvironment_throwsNamingIt", () => {
    // Act & Assert
    expect(() => assertPublicBuildEnvironment({...completeEnvironment, SITE_ENV: "staging"})).toThrow(/SITE_ENV/u);
  });

  it("assertPublicBuildEnvironment_withAPaddedSiteEnvironment_throwsBecauseTheSiteComparesItExactly", () => {
    // Act & Assert
    expect(() => assertPublicBuildEnvironment({...completeEnvironment, SITE_ENV: " PRODUCTION "})).toThrow(/SITE_ENV/u);
  });

  it("readPublicBuildEnvironment_withAllValues_returnsOnlyTheSiteValues", () => {
    // Act
    const values = readPublicBuildEnvironment(completeEnvironment);

    // Assert
    expect(values).toEqual({SITE_ENV: "DEVELOPMENT", SITE_URL: "https://localhost:3000", SITE_NAME: "dev.arolariu.ro"});
  });

  it("assertPublicBuildEnvironment_whenFailing_pointsAtTheExpLauncher", () => {
    // Act & Assert
    expect(() => assertPublicBuildEnvironment({})).toThrow(/exp run/u);
  });
});
