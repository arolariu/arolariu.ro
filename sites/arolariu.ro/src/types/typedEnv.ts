/**
 * @fileoverview Type-safe environment variable modeling for the website.
 * @module sites/arolariu.ro/src/types/typedEnv
 */

/**
 * Infers the site name based on the environment.
 *
 * @remarks
 * This conditional type maps environment strings to their corresponding site names:
 * - `"production"` → `"arolariu.ro"`
 * - `"development"` → `"dev.arolariu.ro"`
 * - Any other value → `never` (compile-time error)
 *
 * @template TEnvironment - The environment string literal type
 *
 * @example
 * ```typescript
 * type ProdSite = SiteName<"production">; // "arolariu.ro"
 * type DevSite = SiteName<"development">; // "dev.arolariu.ro"
 * ```
 */
type SiteName<TEnvironment extends string> = TEnvironment extends "production"
  ? "arolariu.ro"
  : TEnvironment extends "development"
    ? "dev.arolariu.ro"
    : never;

/**
 * Infers the site URL based on the environment.
 *
 * @remarks
 * Maps environment strings to their corresponding fully-qualified URLs:
 * - `"production"` → `"https://arolariu.ro"`
 * - `"development"` → `"https://dev.arolariu.ro"`
 * - Any other value → `never` (compile-time error)
 *
 * @template TEnvironment - The environment string literal type
 *
 * @example
 * ```typescript
 * type ProdUrl = SiteUrl<"production">; // "https://arolariu.ro"
 * type DevUrl = SiteUrl<"development">; // "https://dev.arolariu.ro"
 * ```
 */
type SiteUrl<TEnvironment extends string> = TEnvironment extends "production"
  ? "https://arolariu.ro"
  : TEnvironment extends "development"
    ? "https://dev.arolariu.ro"
    : never;

/**
 * Build-time website metadata that is intentionally injected into the Next.js bundle.
 *
 * @remarks
 * **Environment Variables**:
 * - `SITE_ENV`: Uppercase environment identifier ("PRODUCTION" | "DEVELOPMENT")
 * - `SITE_NAME`: Human-readable site name (inferred from environment)
 * - `SITE_URL`: Fully-qualified HTTPS URL (inferred from environment)
 *
 * @template TEnvironment - The environment type ("production" | "development")
 *
 * @example
 * ```typescript
 * const prodVars: SiteEnvironmentVariables<"production"> = {
 *   SITE_ENV: "PRODUCTION",
 *   SITE_NAME: "arolariu.ro",
 *   SITE_URL: "https://arolariu.ro",
 * };
 * ```
 */
type SiteEnvironmentVariables<TEnvironment extends "production" | "development"> = Readonly<{
  readonly SITE_ENV: Uppercase<TEnvironment>;
  readonly SITE_NAME: SiteName<TEnvironment>;
  readonly SITE_URL: SiteUrl<TEnvironment>;
}>;

/**
 * Optional API base URL bridged from exp at startup.
 *
 * @remarks
 * Runtime API endpoint and auth secret resolution come from exp. `API_URL` is
 * modeled as an optional value because it only exists after exp initialization.
 */
type ApiEnvironmentVariables = Readonly<{
  readonly API_URL?: string;
}>;

/**
 * Accepted authentication-related deployment inputs.
 *
 * @remarks
 * `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is intentionally browser-visible because
 * Next.js inlines `NEXT_PUBLIC_*` values at build time. `CLERK_SECRET_KEY`
 * remains server-only.
 *
 * Runtime private values are initialized from exp by `instrumentation.register()`;
 * the website does not start without them.
 *
 * **Secret Management**:
 * - **Every environment**: Stored in exp (backed by Azure App Configuration) and applied to the process at startup; no `.env` file is read
 * - **CI/CD**: Public values come from exp's build-time document; private values are never build inputs
 *
 * @example
 * ```typescript
 * const authVars: AuthEnvironmentVariables = {
 *   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_...",
 *   CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY!,
 * };
 * ```
 */
type AuthEnvironmentVariables = Readonly<{
  readonly NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: string;
  readonly CLERK_SECRET_KEY: string;
  readonly API_JWT?: string;
  readonly API_JWT_ISSUER?: string;
  readonly API_JWT_AUDIENCE?: string;
  readonly RESEND_API_KEY?: string;
}>;

/**
 * Accepted Azure runtime identifiers for managed identity-aware deployments.
 *
 * @remarks
 * These values are optional because local Docker execution intentionally omits
 * them and falls back to the `http://exp` service address.
 */
type AzureRuntimeEnvironmentVariables = Readonly<
  Partial<{
    readonly AZURE_CLIENT_ID: string;
    readonly AZURE_TENANT_ID: string;
    readonly AZURE_SUBSCRIPTION_ID: string;
  }>
>;

/**
 * Optional runtime inputs bridged from exp at startup.
 */
type ExpBridgedRuntimeEnvironmentVariables = Readonly<
  Partial<{
    readonly STORAGE_BLOB_ENDPOINT: string;
  }>
>;

/**
 * Build metadata injected during container/image creation.
 *
 * @remarks
 * **Environment Variables**:
 * - `TIMESTAMP`: ISO 8601 build timestamp (e.g., "2025-11-26T12:00:00Z")
 * - `COMMIT_SHA`: Git commit hash for traceability
 *
 * The commit SHA is attached to telemetry spans for deployment tracking.
 */
type MetadataEnvironmentVariables = Readonly<{
  readonly TIMESTAMP: string;
  readonly COMMIT_SHA: string;
}>;

/**
 * Consolidated environment-variable contract for the website.
 *
 * @remarks
 * The preferred runtime contract is now:
 * - site metadata (`SITE_*`)
 * - Clerk keys
 * - build metadata (`TIMESTAMP`, `COMMIT_SHA`)
 * - optional Azure managed-identity identifiers
 *
 * API endpoint, auth secret, Resend key, and storage endpoint come from exp at
 * runtime and are applied to the process at startup; nothing falls back to a file.
 *
 * @template SiteEnv - The site environment ("production" | "development")
 *
 * @example
 * ```typescript
 * const prodEnv: TypedEnvironment<"production"> = {
 *   SITE_ENV: "PRODUCTION",
 *   SITE_NAME: "arolariu.ro",
 *   SITE_URL: "https://arolariu.ro",
 *   // ... other required variables
 * };
 * ```
 *
 * @see {@link SiteEnvironmentVariables}
 * @see {@link ApiEnvironmentVariables}
 * @see {@link AuthEnvironmentVariables}
 * @see {@link MetadataEnvironmentVariables}
 */
export type TypedEnvironment<SiteEnv extends "production" | "development"> = Readonly<
  SiteEnvironmentVariables<SiteEnv>
    & ApiEnvironmentVariables
    & AuthEnvironmentVariables
    & AzureRuntimeEnvironmentVariables
    & ExpBridgedRuntimeEnvironmentVariables
    & MetadataEnvironmentVariables
>;

/**
 * Production website environment contract.
 *
 * @remarks
 * Inferred values: `SITE_NAME: "arolariu.ro"`, `SITE_URL: "https://arolariu.ro"`.
 */
export type TypedProductionEnvironmentVariablesType = TypedEnvironment<"production">;

/**
 * Development website environment contract.
 *
 * @remarks
 * Inferred values: `SITE_NAME: "dev.arolariu.ro"`, `SITE_URL: "https://dev.arolariu.ro"`.
 */
export type TypedDevelopmentEnvironmentVariablesType = TypedEnvironment<"development">;

/**
 * Union of environment keys that must always be treated as secrets.
 *
 * @remarks
 * `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is intentionally excluded because it is
 * designed for browser exposure.
 */
export type SecretEnvironmentVariablesType = Extract<
  keyof (TypedProductionEnvironmentVariablesType | TypedDevelopmentEnvironmentVariablesType),
  "CLERK_SECRET_KEY" | "API_JWT" | "RESEND_API_KEY"
>;
