/**
 * @fileoverview Unit tests for the /api/user route handler.
 * @module sites/arolariu.ro/src/app/api/user/route/tests
 */

import {withSpan} from "@/instrumentation.server";
import {fetchApiJwtAudience, fetchApiJwtIssuer, fetchApiJwtSecret} from "@/lib/config/configProxy";
import {EMPTY_GUID, generateGuid} from "@/lib/utils.generic";
import {createJwtToken} from "@/lib/utils.server";
import type {UserInformation} from "@/types";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {GET} from "./route";

// Create hoisted mocks.
// mockFetchApiJwtSecret is hoisted separately so we can re-apply its
// implementation in beforeEach (mockReset: true in vitest.config.ts clears all
// mock implementations between tests).
const {mockAuth, mockCurrentUser} = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockCurrentUser: vi.fn(),
}));

const mockCreateJwtToken = vi.mocked(createJwtToken);
const mockFetchApiJwtSecret = vi.mocked(fetchApiJwtSecret);
const mockFetchApiJwtIssuer = vi.mocked(fetchApiJwtIssuer);
const mockFetchApiJwtAudience = vi.mocked(fetchApiJwtAudience);
const mockWithSpan = vi.mocked(withSpan);

// Mock Clerk functions
vi.mock("@clerk/nextjs/server", () => ({
  auth: mockAuth,
  currentUser: mockCurrentUser,
}));

describe("GET /api/user", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // mockReset: true clears all implementations; re-apply defaults here.
    mockFetchApiJwtSecret.mockResolvedValue("mock-api-jwt-secret");
    mockFetchApiJwtIssuer.mockResolvedValue("https://issuer-from-exp.test");
    mockFetchApiJwtAudience.mockResolvedValue("https://audience-from-exp.test");
    // Default withSpan implementation that provides span object and handles nested withSpan calls
    mockWithSpan.mockImplementation(async (_spanName, fn) => {
      const mockSpan = {
        setAttributes: vi.fn(),
      };
      try {
        return await fn(mockSpan as unknown as Parameters<typeof fn>[0]);
      } catch (error) {
        // Re-throw to allow outer withSpan to catch
        throw error;
      }
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("should return authenticated user information with Clerk", async () => {
    const mockUser = {
      id: "user-123",
      firstName: "John",
      lastName: "Doe",
      emailAddresses: [{emailAddress: "john@example.com"}],
    };

    const mockToken = "mock-generated-jwt-token";
    const expectedUserIdentifier = generateGuid("user-123");

    mockAuth.mockResolvedValue({
      isAuthenticated: true,
      userId: "user-123",
    });

    mockCurrentUser.mockResolvedValue(mockUser);
    mockCreateJwtToken.mockResolvedValue(mockToken);

    const response = await GET();

    expect(response.status).toBe(200);
    const data: UserInformation = await response.json();

    expect(data).toEqual({
      user: mockUser,
      userIdentifier: expectedUserIdentifier,
      userJwt: mockToken,
    });

    expect(mockAuth).toHaveBeenCalled();
    expect(mockCurrentUser).toHaveBeenCalled();
  });

  it("should return guest user information when not authenticated", async () => {
    mockAuth.mockResolvedValue({
      isAuthenticated: false,
      userId: null,
    });

    const mockGuestToken = "mock-guest-jwt-token";
    mockCreateJwtToken.mockResolvedValue(mockGuestToken);

    const response = await GET();

    expect(response.status).toBe(200);
    const data: UserInformation = await response.json();

    expect(data).toEqual({
      user: null,
      userIdentifier: EMPTY_GUID,
      userJwt: mockGuestToken,
    });

    expect(mockAuth).toHaveBeenCalled();
    expect(mockCurrentUser).not.toHaveBeenCalled();
    expect(mockCreateJwtToken).toHaveBeenCalledWith(
      expect.objectContaining({
        iss: "https://issuer-from-exp.test",
        aud: "https://audience-from-exp.test",
        sub: "guest",
        role: "guest",
        userIdentifier: EMPTY_GUID,
      }),
      "mock-api-jwt-secret",
    );
  });

  it("should generate JWT with proper expiration for guest users", async () => {
    mockAuth.mockResolvedValue({
      isAuthenticated: false,
      userId: null,
    });

    mockCreateJwtToken.mockResolvedValue("guest-token");

    await GET();

    expect(mockCreateJwtToken).toHaveBeenCalledWith(
      expect.objectContaining({
        exp: expect.any(Number),
        iat: expect.any(Number),
        nbf: expect.any(Number),
      }),
      "mock-api-jwt-secret",
    );

    const callArgs = mockCreateJwtToken.mock.calls[0]?.[0] as Record<string, unknown>;
    const exp = callArgs["exp"] as number;
    const iat = callArgs["iat"] as number;

    // Verify expiration is 5 minutes (300 seconds) after issued time
    expect(exp - iat).toBe(300);
  });

  it("should handle empty token from JWT generation", async () => {
    const mockUser = {
      id: "user-456",
      firstName: "Jane",
      lastName: "Smith",
      emailAddresses: [{emailAddress: "jane@example.com"}],
    };

    const expectedUserIdentifier = generateGuid("user-456");

    mockAuth.mockResolvedValue({
      isAuthenticated: true,
      userId: "user-456",
    });
    mockCurrentUser.mockResolvedValue(mockUser);
    // Return empty string to simulate token generation returning empty
    mockCreateJwtToken.mockResolvedValue("");

    const response = await GET();

    expect(response.status).toBe(200);
    const data: UserInformation = await response.json();

    expect(data).toEqual({
      user: mockUser,
      userIdentifier: expectedUserIdentifier,
      userJwt: "",
    });
  });

  it("should return fallback guest user on error", async () => {
    mockAuth.mockRejectedValue(new Error("Auth service error"));

    const response = await GET();

    expect(response.status).toBe(200);
    const data: UserInformation = await response.json();

    expect(data).toEqual({
      user: null,
      userIdentifier: EMPTY_GUID,
      userJwt: "",
    });
  });

  it("should call telemetry functions for authenticated users", async () => {
    const mockUser = {
      id: "user-telemetry",
      emailAddresses: [{emailAddress: "telemetry@example.com"}],
    };
    mockAuth.mockResolvedValue({
      isAuthenticated: true,
      userId: "user-telemetry",
    });

    mockCurrentUser.mockResolvedValue(mockUser);
    mockCreateJwtToken.mockResolvedValue("token");

    await GET();

    // Verify withSpan was called with correct name
    expect(mockWithSpan).toHaveBeenCalledWith(
      "api.user.get",
      expect.any(Function),
      expect.objectContaining({
        "service.name": "arolariu-website",
        component: "api",
      }),
    );
  });

  it("should call telemetry functions for guest users", async () => {
    mockAuth.mockResolvedValue({
      isAuthenticated: false,
      userId: null,
    });

    mockCreateJwtToken.mockResolvedValue("guest-token");

    await GET();

    expect(mockWithSpan).toHaveBeenCalledWith("api.user.get", expect.any(Function), expect.any(Object));
  });

  it("should handle undefined userId from auth", async () => {
    mockAuth.mockResolvedValue({
      isAuthenticated: false,
      userId: undefined,
    });

    mockCreateJwtToken.mockResolvedValue("token");

    const response = await GET();

    expect(response.status).toBe(200);
    const data: UserInformation = await response.json();

    // Should treat as guest user
    expect(data.user).toBeNull();
    expect(data.userIdentifier).toBe(EMPTY_GUID);
  });

  it("should handle non-Error exception types and fallback to guest user", async () => {
    mockAuth.mockRejectedValue("String error"); // Throw a non-Error type

    const response = await GET();

    expect(response.status).toBe(200);
    const data: UserInformation = await response.json();

    // Should fallback to guest user on non-Error exception
    expect(data.user).toBeNull();
    expect(data.userIdentifier).toBe(EMPTY_GUID);
  });

  it("should use primary phone number when no email addresses exist", async () => {
    const mockUser = {
      id: "user-phone-only",
      firstName: "Phone",
      lastName: "User",
      emailAddresses: [],
      primaryPhoneNumber: {phoneNumber: "+1-555-0123"},
      phoneNumbers: [{phoneNumber: "+1-555-0456"}],
    };

    const mockToken = "mock-jwt-token";
    const expectedUserIdentifier = generateGuid("user-phone-only");

    mockAuth.mockResolvedValue({
      isAuthenticated: true,
      userId: "user-phone-only",
    });
    mockCurrentUser.mockResolvedValue(mockUser);
    mockCreateJwtToken.mockResolvedValue(mockToken);

    await GET();

    expect(mockCreateJwtToken).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: "+1-555-0123",
        userIdentifier: expectedUserIdentifier,
      }),
      expect.any(String),
    );
  });

  it("should use first phone number when no primary phone exists", async () => {
    const mockUser = {
      id: "user-secondary-phone",
      firstName: "Secondary",
      lastName: "Phone",
      emailAddresses: [],
      primaryPhoneNumber: null,
      phoneNumbers: [{phoneNumber: "+1-555-0789"}],
    };

    const mockToken = "mock-jwt-token";
    const expectedUserIdentifier = generateGuid("user-secondary-phone");

    mockAuth.mockResolvedValue({
      isAuthenticated: true,
      userId: "user-secondary-phone",
    });
    mockCurrentUser.mockResolvedValue(mockUser);
    mockCreateJwtToken.mockResolvedValue(mockToken);

    await GET();

    expect(mockCreateJwtToken).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: "+1-555-0789",
        userIdentifier: expectedUserIdentifier,
      }),
      expect.any(String),
    );
  });

  it("should use user id when no email or phone exists", async () => {
    const mockUser = {
      id: "user-id-only",
      firstName: "Id",
      lastName: "Only",
      emailAddresses: [],
      primaryPhoneNumber: null,
      phoneNumbers: [],
    };

    const mockToken = "mock-jwt-token";
    const expectedUserIdentifier = generateGuid("user-id-only");

    mockAuth.mockResolvedValue({
      isAuthenticated: true,
      userId: "user-id-only",
    });
    mockCurrentUser.mockResolvedValue(mockUser);
    mockCreateJwtToken.mockResolvedValue(mockToken);

    await GET();

    expect(mockCreateJwtToken).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: "user-id-only",
        userIdentifier: expectedUserIdentifier,
      }),
      expect.any(String),
    );
  });

  it("should sign an authenticated user's token with the issuer and audience exp serves", async () => {
    mockAuth.mockResolvedValue({isAuthenticated: true, userId: "user-123"});
    mockCurrentUser.mockResolvedValue({id: "user-123", emailAddresses: [{emailAddress: "john@example.com"}]});
    mockCreateJwtToken.mockResolvedValue("token");

    await GET();

    expect(mockCreateJwtToken).toHaveBeenCalledWith(
      expect.objectContaining({iss: "https://issuer-from-exp.test", aud: "https://audience-from-exp.test", role: "user"}),
      "mock-api-jwt-secret",
    );
  });

  it.each([
    ["issuer", () => mockFetchApiJwtIssuer.mockResolvedValue(" ")],
    ["audience", () => mockFetchApiJwtAudience.mockResolvedValue("")],
  ] as const)("should not sign a token when the exp %s is blank, and fall back to the tokenless guest", async (_name, blank) => {
    mockAuth.mockResolvedValue({isAuthenticated: false, userId: null});
    blank();

    const response = await GET();

    const data: UserInformation = await response.json();
    expect(data.userJwt).toBe("");
    expect(mockCreateJwtToken).not.toHaveBeenCalled();
  });

  it("should throw and fallback to guest when jwtSecret is falsy", async () => {
    mockAuth.mockResolvedValue({
      isAuthenticated: false,
      userId: null,
    });
    // fetchApiJwtSecret returns empty string → the guard at line 151 throws
    mockFetchApiJwtSecret.mockResolvedValue("");

    const response = await GET();

    expect(response.status).toBe(200);
    const data: UserInformation = await response.json();

    // Error catch block returns fallback guest user
    expect(data.user).toBeNull();
    expect(data.userIdentifier).toBe(EMPTY_GUID);
    expect(data.userJwt).toBe("");
  });

  it("should throw and fallback to guest when jwtSecret is empty string", async () => {
    mockAuth.mockResolvedValue({
      isAuthenticated: true,
      userId: "user-123",
    });
    // fetchApiJwtSecret returns empty string → the guard at line 151 throws
    mockFetchApiJwtSecret.mockResolvedValue("");

    const response = await GET();

    expect(response.status).toBe(200);
    const data: UserInformation = await response.json();

    expect(data.user).toBeNull();
    expect(data.userIdentifier).toBe(EMPTY_GUID);
    expect(data.userJwt).toBe("");
  });

  it("should use N/A when user object has no identifiers", async () => {
    const mockUser = {
      id: null,
      firstName: "Anonymous",
      lastName: "User",
      emailAddresses: [],
      primaryPhoneNumber: null,
      phoneNumbers: [],
    };

    const mockToken = "mock-jwt-token";
    const expectedUserIdentifier = generateGuid("user-anon");

    mockAuth.mockResolvedValue({
      isAuthenticated: true,
      userId: "user-anon",
    });
    mockCurrentUser.mockResolvedValue(mockUser);
    mockCreateJwtToken.mockResolvedValue(mockToken);

    await GET();

    expect(mockCreateJwtToken).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: "N/A",
        userIdentifier: expectedUserIdentifier,
      }),
      expect.any(String),
    );
  });

  // Production sits behind Azure Front Door, which caches a GET response that has no
  // Cache-Control header for one to three days and leaves cookies out of the cache key,
  // so a storable response would replay one visitor's identity to everyone else.
  describe("response caching", () => {
    it("forbids storing authenticated responses, which carry the Clerk user and a JWT", async () => {
      mockAuth.mockResolvedValue({isAuthenticated: true, userId: "user-123"});
      mockCurrentUser.mockResolvedValue({id: "user-123", emailAddresses: [{emailAddress: "john@example.com"}]});
      mockCreateJwtToken.mockResolvedValue("mock-generated-jwt-token");

      const response = await GET();

      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    });

    it("forbids storing guest responses, so signed-in users never receive a cached guest identity", async () => {
      mockAuth.mockResolvedValue({isAuthenticated: false, userId: null});
      mockCreateJwtToken.mockResolvedValue("mock-guest-jwt-token");

      const response = await GET();

      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    });

    it("forbids storing the guest fallback returned after an error", async () => {
      mockAuth.mockRejectedValue(new Error("Auth service error"));

      const response = await GET();

      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    });
  });
});
