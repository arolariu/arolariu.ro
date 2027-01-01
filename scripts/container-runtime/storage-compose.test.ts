// @vitest-environment node
/**
 * @fileoverview Contract tests for the selfhost exp service's seed overrides.
 * @module scripts/container-runtime/storage-compose.test
 *
 * @remarks
 * The seed file holds host-perspective values. Under Aspire the AppHost overrides the infrastructure endpoints; in the
 * selfhost stack the compose file must do the same with service names, or the API container reaches for `localhost`.
 */

import {readFile} from "node:fs/promises";

import {describe, expect, it} from "vitest";

const repositoryFile = (path: string): Promise<string> => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

const OVERRIDE_PREFIX = "EXP_SEED_OVERRIDE__";

const overrideKeys = (source: string): readonly string[] =>
  [...source.matchAll(/EXP_SEED_OVERRIDE__\w+/gu)].map((match) => match[0]).sort();

describe("selfhost exp seed overrides", () => {
  it("override_the_same_infrastructure_keys_as_the_apphost", async () => {
    // Arrange
    const compose = await repositoryFile("infra/Local/Storage/docker-compose.yml");
    const appHost = await repositoryFile("tooling/src/AppHost/Applications/Exp/ExpResources.cs");

    // Assert
    const expected = overrideKeys(appHost).filter((key) => key.startsWith(OVERRIDE_PREFIX));
    expect(expected.length).toBeGreaterThan(0);
    expect(overrideKeys(compose)).toEqual(expected);
  });

  it("point_every_endpoint_at_a_service_name_instead_of_localhost", async () => {
    // Act
    const compose = await repositoryFile("infra/Local/Storage/docker-compose.yml");
    const overrides = compose.split("\n").filter((line) => line.includes(OVERRIDE_PREFIX));

    // Assert
    expect(overrides.join("\n")).toContain("Server=mssql,1433;");
    expect(overrides.join("\n")).toContain("AccountEndpoint=http://cosmosdb:8081/;");
    expect(overrides.join("\n")).toContain("http://azurite:10000/devstoreaccount1");
    expect(overrides.join("\n")).toContain("http://api:8080");
    expect(overrides.join("\n")).not.toMatch(/localhost|127\.0\.0\.1/u);
  });

  it("take_the_sql_password_from_the_sql_containers_own_variable", async () => {
    // Act
    const compose = await repositoryFile("infra/Local/Storage/docker-compose.yml");

    // Assert
    expect(compose).toContain("Password=${MSSQL_SA_PASSWORD:-};");
  });
});
