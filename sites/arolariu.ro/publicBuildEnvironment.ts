/**
 * @fileoverview Guard for the public build inputs that `next.config.ts` inlines into the bundle.
 * @module sites/arolariu.ro/publicBuildEnvironment
 *
 * @remarks
 * The exp service owns these values. `node ../../scripts/cli.ts exp run -- <command>` supplies them to
 * local builds and dev servers, and container builds receive them as build arguments. A missing value
 * fails the build instead of silently inlining an empty string.
 */

/** The public build variables every Next.js build and dev server needs. */
export const REQUIRED_PUBLIC_BUILD_VARIABLES = ["SITE_ENV", "SITE_URL", "SITE_NAME"] as const;

/** The validated public build values. */
export type PublicBuildEnvironment = Readonly<Record<(typeof REQUIRED_PUBLIC_BUILD_VARIABLES)[number], string>>;

/**
 * Throws when a required public build variable is missing or blank.
 *
 * @param env - The process environment to validate.
 * @throws {Error} Naming every missing variable and how exp supplies them.
 */
export function assertPublicBuildEnvironment(env: Readonly<Record<string, string | undefined>>): void {
  const missing = REQUIRED_PUBLIC_BUILD_VARIABLES.filter((name) => (env[name] ?? "").trim() === "");
  if (missing.length > 0) {
    throw new Error(
      `Missing public build environment: ${missing.join(", ")}. exp supplies these values: run the command through `
        + "`node ../../scripts/cli.ts exp run -- <command>` (for example `npm run dev` or `npm run build`), "
        + "or pass them as build arguments in a container build.",
    );
  }
}

/**
 * Validates and returns the public build values.
 *
 * @param env - The process environment to read.
 * @returns The `SITE_ENV`, `SITE_URL`, and `SITE_NAME` values.
 * @throws {Error} When {@link assertPublicBuildEnvironment} rejects the environment.
 */
export function readPublicBuildEnvironment(env: Readonly<Record<string, string | undefined>>): PublicBuildEnvironment {
  assertPublicBuildEnvironment(env);
  return {SITE_ENV: env["SITE_ENV"] ?? "", SITE_URL: env["SITE_URL"] ?? "", SITE_NAME: env["SITE_NAME"] ?? ""};
}
