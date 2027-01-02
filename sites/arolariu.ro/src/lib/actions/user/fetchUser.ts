/**
 * @fileoverview Server actions for resolving the current user and issuing BFF tokens.
 * @module sites/arolariu.ro/src/lib/actions/user/fetchUser
 */

"use server";

import {fetchApiJwtAudience, fetchApiJwtIssuer, fetchApiJwtSecret} from "@/lib/config/configProxy";
import {EMPTY_GUID, generateGuid} from "@/lib/utils.generic";
import {createJwtToken} from "@/lib/utils.server";
import type {UserInformation} from "@/types";
import {auth, currentUser, type User} from "@clerk/nextjs/server";

function getUserSubject(user: User | null): string {
  return (
    user?.primaryEmailAddress?.emailAddress
    ?? user?.emailAddresses[0]?.emailAddress
    ?? user?.primaryPhoneNumber?.phoneNumber
    ?? user?.phoneNumbers[0]?.phoneNumber
    ?? user?.id
    ?? "N/A"
  );
}

/**
 * Fetches the current user.
 * @returns A promise of the current user and authentication status.
 */
export async function fetchAaaSUserFromAuthService(): Promise<{isAuthenticated: boolean; user: User | null}> {
  try {
    const user = await currentUser();
    const isAuthenticated = user !== null;
    return {isAuthenticated, user} as const;
  } catch (error) {
    console.error(">>> Error fetching user from Auth Service:", error);
    throw error;
  }
}

/**
 * Fetches the user information from the backend-for-frontend (BFF) API.
 * @returns A promise of the user information including authentication status and user object.
 */
export async function fetchBFFUserFromAuthService(): Promise<Readonly<UserInformation>> {
  try {
    const {isAuthenticated, userId} = await auth();
    const [jwtSecret, jwtIssuer, jwtAudience] = await Promise.all([fetchApiJwtSecret(), fetchApiJwtIssuer(), fetchApiJwtAudience()]);
    if (!jwtSecret) throw new Error("API JWT secret is empty or unavailable — cannot issue token.");
    if (!jwtIssuer.trim() || !jwtAudience.trim())
      throw new Error("API JWT issuer or audience is empty or unavailable — cannot issue token.");

    if (isAuthenticated) {
      const user = await currentUser();
      const userIdentifier = generateGuid(user?.primaryEmailAddress?.emailAddress ?? userId);

      const currentTimestamp = Math.floor(Date.now() / 1000);
      // todo: we don't store the generated token, so we fallback to 5 minutes expiration time.
      const expirationTime = currentTimestamp + 300; // 5 minute expiration

      const jwtPayload = {
        iss: jwtIssuer,
        aud: jwtAudience,
        iat: currentTimestamp,
        nbf: currentTimestamp,
        exp: expirationTime,
        sub: getUserSubject(user),
        userIdentifier,
        role: "user",
      };

      const token = await createJwtToken(jwtPayload, jwtSecret);

      const userInformation: UserInformation = {
        user,
        userIdentifier,
        userJwt: token,
      };

      return userInformation;
    } else {
      const guestIdentifier = EMPTY_GUID;
      const currentTimestamp = Math.floor(Date.now() / 1000);
      // todo: we don't store the generated token, so we fallback to 5 minutes expiration time.
      const expirationTime = currentTimestamp + 300; // 5 minute expiration
      const jwtPayload = {
        iss: jwtIssuer,
        aud: jwtAudience,
        iat: currentTimestamp,
        nbf: currentTimestamp,
        exp: expirationTime,
        sub: "guest",
        userIdentifier: guestIdentifier,
        role: "guest",
      };
      const guestToken = await createJwtToken(jwtPayload, jwtSecret);
      const userInformation: UserInformation = {
        user: null,
        userIdentifier: guestIdentifier,
        userJwt: guestToken,
      };

      return userInformation;
    }
  } catch (error) {
    console.error(">>> Error fetching user from BFF:", error);
    throw error;
  }
}
