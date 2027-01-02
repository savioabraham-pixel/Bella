/** Who is signing in. Only a claim here: the API checks the token for itself. */
export interface Identity {
  /** Shows people which account they picked. */
  label: string;
  firstName: string;
  lastName: string;
  /**
   * Texts a code to this number. Resolves, once the message is on its way, to what checks the
   * code. From then on the token has the number in it. Both fail with words for the person.
   */
  sendCode: (phone: string) => Promise<(code: string) => Promise<void>>;
  /** Asked for again each time, because one is only good for an hour. */
  token: () => Promise<string>;
}

/** Too much was asked of the provider. Asking again only keeps it refusing. */
export class RefusedForNow extends Error {}

/** The test sign-in sends no message, so everybody gets the same code. */
export const TEST_CODE = "123456";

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
  let confirmed: string | undefined;
  return {
    label: `Test account: ${person}`,
    firstName: "",
    lastName: "",
    sendCode: async (phone) => async (code) => {
      if (code !== TEST_CODE) {
        throw new Error(`That code is not right. The test code is ${TEST_CODE}.`);
      }
      confirmed = phone;
    },
    token: async () => testToken(person, confirmed),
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
