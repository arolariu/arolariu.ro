/**
 * @fileoverview Guard for the public build inputs that `next.config.ts` inlines into the bundle.
 * @module sites/arolariu.ro/publicBuildEnvironment
 *
 * @remarks
 * The exp service owns these values. `node ../../scripts/cli.ts exp run -- <command>` supplies them to
 * local builds and dev servers, and container builds receive them as build arguments. A missing value
 * fails the build instead of silently inlining an empty string.
 */

/** The public build variables every Next.js build and dev server needs; Next inlines the `NEXT_PUBLIC_*` one itself. */
export const REQUIRED_PUBLIC_BUILD_VARIABLES = ["SITE_ENV", "SITE_URL", "SITE_NAME", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"] as const;

/** The `next.config.ts` `env` values, each a required build variable. */
const SITE_VARIABLES = ["SITE_ENV", "SITE_URL", "SITE_NAME"] as const;

/** The validated public build values that `next.config.ts` inlines through its `env` block. */
export type PublicBuildEnvironment = Readonly<Record<(typeof SITE_VARIABLES)[number], string>>;

/**
 * Throws when a required public build variable is missing, blank, or malformed.
 *
 * @param env - The process environment to validate.
 * @throws {Error} Naming every missing or malformed variable (never its value) and how exp supplies them.
 */
export function assertPublicBuildEnvironment(env: Readonly<Record<string, string | undefined>>): void {
  const missing = REQUIRED_PUBLIC_BUILD_VARIABLES.filter((name) => (env[name] ?? "").trim() === "");
  const malformed: string[] = [];
  // The site compares SITE_ENV exactly, so a padded label is malformed, not merely untidy.
  const siteEnvironment = env["SITE_ENV"] ?? "";
  if (siteEnvironment.trim() !== "" && siteEnvironment !== "DEVELOPMENT" && siteEnvironment !== "PRODUCTION") {
    malformed.push("SITE_ENV (must be DEVELOPMENT or PRODUCTION)");
  }
  const publishableKey = (env["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"] ?? "").trim();
  // A secret key in this public variable would be inlined into every client bundle.
  if (publishableKey !== "" && !publishableKey.startsWith("pk_")) {
    malformed.push("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY (must be a publishable key starting with pk_)");
  }
  if (missing.length > 0 || malformed.length > 0) {
    const problems = [
      missing.length > 0 ? `missing ${missing.join(", ")}` : undefined,
      malformed.length > 0 ? `invalid ${malformed.join(", ")}` : undefined,
    ];
    throw new Error(
      `Public build environment is not usable: ${problems.filter((problem) => problem !== undefined).join("; ")}. exp supplies these values: run the command through `
        + "`node ../../scripts/cli.ts exp run -- <command>` (for example `npm run dev` or `npm run build`), "
        + "or pass them as build arguments in a container build.",
    );
  }
}

/**
 * Validates and returns the public build values.
 *
 * @param env - The process environment to read.
 * @returns The `SITE_ENV`, `SITE_URL`, and `SITE_NAME` values (the Clerk key is validated but inlined by Next itself).
 * @throws {Error} When {@link assertPublicBuildEnvironment} rejects the environment.
 */
export function readPublicBuildEnvironment(env: Readonly<Record<string, string | undefined>>): PublicBuildEnvironment {
  assertPublicBuildEnvironment(env);
  return {SITE_ENV: env["SITE_ENV"] ?? "", SITE_URL: env["SITE_URL"] ?? "", SITE_NAME: env["SITE_NAME"] ?? ""};
}
