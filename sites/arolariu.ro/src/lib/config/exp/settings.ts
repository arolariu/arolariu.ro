/**
 * @fileoverview Resolves how the website reaches the exp configuration service.
 *
 * Settings are derived from an environment object passed in by the caller and are never cached, so the answer always
 * reflects the environment at the moment of the call and nothing is read while a module is imported.
 *
 * @module sites/arolariu.ro/src/lib/config/exp/settings
 */

/** Azure-hosted exp service URL. */
export const AZURE_EXP_URL = "https://exp.arolariu.ro";

// eslint-disable-next-line sonarjs/no-clear-text-protocols -- local exp uses its Docker-internal HTTP endpoint
export const LOCAL_EXP_URL = "http://exp";

/**
 * Azure AD token scope for the experiments service.
 * Used for Managed Identity bearer-token acquisition in Azure deployments.
 */
export const EXP_SERVICE_TOKEN_SCOPE = "api://950ac239-5c2c-4759-bd83-911e68f6a8c9/.default" as const;

/** How the website reaches exp, and how long it waits for each kind of read. */
export type ExpSettings = Readonly<{
  /** Base URL of the exp service, without a path. */
  baseUrl: string;
  /** Whether this process runs in a cloud deployment, which gets longer budgets and retries. */
  isCloud: boolean;
  /** Whether requests carry an Entra ID bearer token; only the Azure-hosted exp origin requires one. */
  useAzureAuth: boolean;
  /** The App Configuration label to read: PRODUCTION for a production site, DEVELOPMENT otherwise. */
  label: "PRODUCTION" | "DEVELOPMENT";
  /** Deadline for one single-key read. */
  configFetchTimeoutMs: number;
  /** Deadline for one run-time document read, covering headers and body. */
  runtimeFetchTimeoutMs: number;
  /** How many times the startup run-time read is attempted when its deadline expires. */
  runtimeMaxAttempts: number;
  /** Deadline for acquiring the bearer token. */
  authTimeoutMs: number;
}>;

/**
 * Derives the exp settings from an environment.
 *
 * @remarks
 * Priority for the endpoint: `EXP_PROXY_URL`, then cloud detection, then the Docker-internal default. An explicit
 * `INFRA=local` keeps local routing even when an Azure client id exists, because a developer machine can hold a managed
 * identity without being hosted in Azure; Azure App Service is always cloud.
 *
 * @param env - The environment to read; pass `process.env` in production code.
 * @returns The settings for that environment.
 */
export function resolveExpSettings(env: Readonly<Record<string, string | undefined>>): ExpSettings {
  const infrastructure = env["INFRA"]?.trim().toLowerCase();
  const hasAzureClientId = Boolean(env["AZURE_CLIENT_ID"]);
  const isCloud = infrastructure === "azure" || Boolean(env["WEBSITE_INSTANCE_ID"]) || (infrastructure !== "local" && hasAzureClientId);

  const baseUrl = env["EXP_PROXY_URL"]?.trim() || (isCloud ? AZURE_EXP_URL : LOCAL_EXP_URL);
  const useAzureAuth = URL.canParse(baseUrl) && new URL(baseUrl).origin === AZURE_EXP_URL;
  const label = (env["SITE_ENV"] ?? "").trim().toUpperCase() === "PRODUCTION" ? "PRODUCTION" : "DEVELOPMENT";

  return {
    baseUrl,
    isCloud,
    useAzureAuth,
    label,
    // Local exp runs beside the website, so a slower answer means it is unhealthy and the read fails.
    configFetchTimeoutMs: isCloud ? 10_000 : 2000,
    runtimeFetchTimeoutMs: isCloud ? 30_000 : 2000,
    runtimeMaxAttempts: isCloud ? 3 : 1,
    authTimeoutMs: 30_000,
  };
}
