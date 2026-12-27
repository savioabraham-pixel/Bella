/** Who is signing in. Only a claim here: the API checks the token for itself. */
export interface Identity {
  /** Shows people which account they picked. */
  label: string;
  firstName: string;
  lastName: string;
  /** Asked for again each time, because one is only good for an hour. */
  token: (phone?: string) => Promise<string>;
}

const TEST_UID_KEY = "bella.dev-uid";

/**
 * A made-up person who belongs to this browser, for working without a Firebase project.
 *
 * With `AUTH_PROVIDER=mock` the API believes an unsigned token. Settings refuse to start a
 * deployed environment that way, so this cannot be used to impersonate anyone real.
 */
export function testIdentity(): Identity {
  let uid = localStorage.getItem(TEST_UID_KEY);
  if (!uid) {
    uid = `local_${crypto.randomUUID().slice(0, 8)}`;
    localStorage.setItem(TEST_UID_KEY, uid);
  }
  const person = uid;
  return {
    label: `Test account: ${person}`,
    firstName: "",
    lastName: "",
    token: async (phone) => testToken(person, phone),
  };
}

/** The next person at this browser gets a test account of their own. */
export function forgetTestIdentity(): void {
  localStorage.removeItem(TEST_UID_KEY);
}

function testToken(uid: string, phone?: string): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

  const now = Math.floor(Date.now() / 1000);
  return [
    encode({ alg: "HS256", typ: "JWT" }),
    encode({
      sub: uid,
      email: `${uid}@example.test`,
      email_verified: true,
      ...(phone ? { phone_number: phone } : {}),
      iat: now,
      exp: now + 3600,
      firebase: { sign_in_provider: "google.com" },
    }),
    // Not checked in mock mode, but the API still refuses one that is not valid base64url.
    encode({ signature: "none" }),
  ].join(".");
}
