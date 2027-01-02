import {afterEach, beforeEach, vi} from "vitest";

const clerk = vi.hoisted(() => ({
  auth: vi.fn<() => Promise<{isAuthenticated: true; userId: string}>>(),
  currentUser: vi.fn<() => Promise<{primaryEmailAddress: {emailAddress: string}} | null>>(async () => null),
}));
vi.mock("@clerk/nextjs/server", () => clerk);

export const auth = clerk.auth;
export const currentUser = clerk.currentUser;
export const apiUrl = "https://api.example.test";
export const jwtSecret = "invoice-test-key-not-used-outside-vitest";
export const jwtIssuer = "https://issuer.example.test";
export const jwtAudience = "https://audience.example.test";
export const fetchAtHttp = vi.fn<typeof globalThis.fetch>();

/**
 * Loads the config proxy lazily: its exp endpoint is fixed when it first loads, so a test file's own
 * environment stubs must be in place before this setup file touches it.
 */
function loadConfigProxy(): Promise<typeof import("@/lib/config/configProxy")> {
  return import("@/lib/config/configProxy");
}

/** Seeds one value in the config proxy cache, the boundary exp answers through, so no test reaches a live exp. */
async function seedExpValue(name: string, value: string): Promise<void> {
  const {setCachedConfigValue} = await loadConfigProxy();
  setCachedConfigValue(name, {
    name,
    value,
    availableForTargets: ["website"],
    availableInDocuments: ["run-time"],
    requiredInDocuments: [],
    description: "Seeded by the server-http test setup.",
    usage: "test",
    refreshIntervalSeconds: 3600,
    fetchedAt: new Date().toISOString(),
  });
}

beforeEach(async () => {
  await seedExpValue("Endpoints:Service:Api", apiUrl);
  await seedExpValue("Auth:JWT:Secret", jwtSecret);
  await seedExpValue("Auth:JWT:Issuer", jwtIssuer);
  await seedExpValue("Auth:JWT:Audience", jwtAudience);
  vi.stubGlobal("fetch", fetchAtHttp);
  auth.mockResolvedValue({isAuthenticated: true, userId: "user-1"});
});

afterEach(async () => {
  const {invalidateConfigValueCache} = await loadConfigProxy();
  invalidateConfigValueCache();
  vi.unstubAllGlobals();
});
