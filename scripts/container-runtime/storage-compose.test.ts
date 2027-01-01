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

import {INFRASTRUCTURE_OWNED_CONFIGURATION_KEYS} from "../inspection/python.ts";

const repositoryFile = (path: string): Promise<string> => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

const OVERRIDE_PREFIX = "EXP_SEED_OVERRIDE__";

/** Drops YAML (`#`) and C# (`//`) comment lines, so a key that is only mentioned in a comment cannot satisfy a parity check. */
const withoutComments = (source: string): string =>
  source
    .split(/\r?\n/u)
    .filter((line) => !/^\s*(?:#|\/\/)/u.test(line))
    .join("\n");

const overrideKeys = (source: string): readonly string[] =>
  [...withoutComments(source).matchAll(/EXP_SEED_OVERRIDE__\w+/gu)].map((match) => match[0]).sort();

describe("selfhost exp seed overrides", () => {
  it("override_the_same_infrastructure_keys_as_the_apphost", async () => {
    // Arrange
    const compose = await repositoryFile("infra/Local/Storage/docker-compose.yml");
    const appHost = await repositoryFile("tooling/src/AppHost/Applications/Exp/ExpResources.cs");

    // Assert
    const expected = overrideKeys(appHost).filter((key) => key.startsWith(OVERRIDE_PREFIX));
    expect(expected.length).toBeGreaterThan(1);
    expect(overrideKeys(compose)).toEqual(expected);
  });

  it("count_only_keys_that_are_set_not_keys_a_comment_mentions", () => {
    // Arrange
    const source = [
      "# EXP_SEED_OVERRIDE__Only__InAComment",
      "  // EXP_SEED_OVERRIDE__AlsoOnlyInAComment",
      "- EXP_SEED_OVERRIDE__Real__Key=1",
    ].join("\n");

    // Act / Assert
    expect(overrideKeys(source)).toEqual(["EXP_SEED_OVERRIDE__Real__Key"]);
  });

  it("serve_the_selfhost_website_url_the_frontend_is_built_and_published_with", async () => {
    // Act
    const compose = await repositoryFile("infra/Local/Storage/docker-compose.yml");
    const frontend = await repositoryFile("infra/Local/Frontend/docker-compose.yml");

    // Assert: the website container serves plain HTTP on host port 3000, not the seed file's https://localhost:3000.
    expect(compose).toContain("EXP_SEED_OVERRIDE__Site__Url=http://localhost:3000");
    expect(frontend).toContain('- "3000:3000"');
  });

  it("are_exactly_the_keys_doctor_exempts_from_seed_placeholder_checks", async () => {
    // Arrange
    const appHost = await repositoryFile("tooling/src/AppHost/Applications/Exp/ExpResources.cs");

    // Act
    const overridden = overrideKeys(appHost)
      .map((key) => key.slice(OVERRIDE_PREFIX.length).replaceAll("__", ":"))
      .sort();

    // Assert
    expect([...INFRASTRUCTURE_OWNED_CONFIGURATION_KEYS].sort()).toEqual(overridden);
  });

  it("point_every_endpoint_at_a_service_name_instead_of_localhost", async () => {
    // Act
    const compose = await repositoryFile("infra/Local/Storage/docker-compose.yml");
    const overrides = compose.split("\n").filter((line) => line.includes(`${OVERRIDE_PREFIX}Endpoints__`));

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

  it("publish_exp_on_loopback_only_because_its_admin_api_is_unauthenticated", async () => {
    // Act
    const compose = await repositoryFile("infra/Local/Storage/docker-compose.yml");

    // Assert
    expect(compose).toContain('- "127.0.0.1:5002:8080"');
    expect(compose).not.toMatch(/- "5002:8080"/u);
  });
});

describe("local App Configuration emulator definitions", () => {
  const composeFiles = ["infra/Local/Storage/docker-compose.yml", "infra/Local/ConfigStore/docker-compose.yml"] as const;
  const constant = (source: string, name: string): string => {
    const match = new RegExp(`${name}\\s*=\\s*"([^"]+)"`, "u").exec(source);
    if (match?.[1] === undefined) {
      throw new Error(`Constants.cs does not define ${name}.`);
    }
    return match[1];
  };

  it.each(composeFiles)("%s_pins_the_image_digest_and_credential_the_apphost_uses", async (file) => {
    // Arrange
    const compose = await repositoryFile(file);
    const constants = await repositoryFile("tooling/src/AppHost/Constants.cs");

    // Assert
    expect(compose).toContain(`@sha256:${constant(constants, "AppConfigurationEmulatorImageSha256")}`);
    expect(compose).toContain(`Tenant__AccessKeys__0__Id: "${constant(constants, "AppConfigurationHmacId")}"`);
    expect(compose).toContain(`Tenant__AccessKeys__0__Secret: "${constant(constants, "AppConfigurationHmacSecret")}"`);
  });

  it("keeps_the_emulator_in_the_selfhost_profile_so_a_storage_only_up_leaves_the_standalone_port_free", async () => {
    // Arrange
    const compose = await repositoryFile("infra/Local/Storage/docker-compose.yml");
    const service = (name: string): string => {
      const match = new RegExp(`^  ${name}:\\r?\\n(?<body>(?:(?:   .*)?\\r?\\n)+)`, "mu").exec(compose);
      if (match?.groups?.["body"] === undefined) {
        throw new Error(`The Storage compose file does not define ${name}.`);
      }
      return match.groups["body"];
    };

    // Assert
    expect(service("appconfig")).toMatch(/^    profiles: \[selfhost\]/mu);
    expect(service("exp")).toMatch(/^    profiles: \[selfhost\]/mu);
  });

  it("uses_the_credential_of_the_emulator_in_the_exp_connection_string", async () => {
    // Arrange
    const compose = await repositoryFile("infra/Local/Storage/docker-compose.yml");
    const constants = await repositoryFile("tooling/src/AppHost/Constants.cs");

    // Assert
    expect(compose).toContain(
      `EXP_APPCONFIG_CONNECTION_STRING=Endpoint=http://appconfig:8483;Id=${constant(constants, "AppConfigurationHmacId")};Secret=${constant(constants, "AppConfigurationHmacSecret")}`,
    );
  });

  it.each([
    ["sites/exp.arolariu.ro/project.json", "localhost"],
    ["scripts/container-runtime/image.ts", "host.docker.internal"],
  ] as const)("%s_reaches_the_emulator_with_the_apphost_port_and_credential", async (file, host) => {
    // Arrange
    const source = await repositoryFile(file);
    const constants = await repositoryFile("tooling/src/AppHost/Constants.cs");
    const port = /AppConfigurationPort\s*=\s*(?<port>\d+)/u.exec(constants)?.groups?.["port"];

    // Assert
    expect(port).toBeDefined();
    expect(source).toContain(
      `Endpoint=http://${host}:${port};Id=${constant(constants, "AppConfigurationHmacId")};Secret=${constant(constants, "AppConfigurationHmacSecret")}`,
    );
  });
});
