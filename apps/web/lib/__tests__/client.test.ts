import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_KEY, api, streamReply } from "@/lib/client";
import { testIdentity } from "@/lib/identity";
import { LEGAL_VERSION } from "@/lib/legal";

const tokenFor = (person: string, issue: number) =>
  `x.${btoa(JSON.stringify({ sub: person, issue }))}.x`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const expired = () => json({ error: { code: "token_expired", message: "Expired" } }, 401);

let storage: Map<string, string>;
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

const signInAs = (person: string, token: string) =>
  storage.set(SESSION_KEY, JSON.stringify({ token, user: { id: person } }));

const bearerOf = (init: RequestInit) =>
  (init.headers as Record<string, string>).Authorization?.replace("Bearer ", "");

const refreshCalls = () =>
  fetchMock.mock.calls.filter(([url]) => url.endsWith("/auth/refresh")).length;

beforeEach(() => {
  storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  // The real lock runs its callbacks one after another, which is what matters here.
  let queue: Promise<unknown> = Promise.resolve();
  vi.stubGlobal("navigator", {
    locks: {
      request: (_name: string, callback: () => Promise<unknown>) =>
        (queue = queue.then(callback, callback)),
    },
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  fetchMock.mockReset();
});

describe("lists", () => {
  it("reads every page, so a long chat keeps its newest messages", async () => {
    fetchMock.mockImplementation(async (url) =>
      url.includes("cursor=a%2Fb")
        ? json({ items: [{ seq: 101 }], next_cursor: null })
        : json({ items: [{ seq: 1 }], next_cursor: "a/b" }),
    );

    const { items } = await api.listMessages(tokenFor("ann", 1), "t1");

    expect(items.map((message) => message.seq)).toEqual([1, 101]);
  });
});

describe("agreeing to the privacy notice and the terms", () => {
  it("records both, with the version that was shown", async () => {
    fetchMock.mockImplementation(async () => json({}, 201));

    await api.acceptLegal(tokenFor("ann", 1));

    const sent = fetchMock.mock.calls.map(
      ([, init]) => JSON.parse(init.body as string) as unknown,
    );
    expect(sent).toEqual([
      { kind: "privacy", version: LEGAL_VERSION, granted: true },
      { kind: "terms", version: LEGAL_VERSION, granted: true },
    ]);
  });

  it("fails when the record could not be saved", async () => {
    fetchMock.mockImplementation(async () => json({}, 500));

    await expect(api.acceptLegal(tokenFor("ann", 1))).rejects.toThrow();
  });
});

it("switches remembering off as a consent that is taken back", async () => {
  fetchMock.mockImplementation(async () => json({}, 201));

  await api.setRemembering(tokenFor("ann", 1), false);

  const [url, init] = fetchMock.mock.calls[0] ?? [];
  expect(url).toMatch(/\/me\/consents$/);
  expect(JSON.parse(init?.body as string)).toEqual({
    kind: "memory_storage",
    version: LEGAL_VERSION,
    granted: false,
  });
});

it("says in plain words that there is no connection", async () => {
  fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

  await expect(api.readProfile(tokenFor("ann", 1))).rejects.toThrow(
    "Bella cannot be reached",
  );
});

it("leaves the language to Bella with null, which the API tells from not sent", async () => {
  fetchMock.mockImplementation(async () => json({}));

  await api.pickLanguage(tokenFor("ann", 1), null);

  const [url, init] = fetchMock.mock.calls[0] ?? [];
  expect(url).toMatch(/\/me\/preferences$/);
  expect(init?.method).toBe("PATCH");
  expect(JSON.parse(init?.body as string)).toEqual({ reply_language: null });
});

describe("coming back", () => {
  const agreed = ["privacy", "terms"].map((kind) => ({
    kind,
    version: LEGAL_VERSION,
    granted: true,
  }));
  const serve = (session: Response, consents: object[] = agreed) =>
    fetchMock.mockImplementation(async (url) =>
      url.endsWith("/auth/session") ? session : json({ items: consents }),
    );
  const account = (onboarding_complete: boolean) =>
    json({ access_token: tokenFor("ann", 1), user: { id: "ann", onboarding_complete } });

  it("goes straight in, and never creates an account by asking", async () => {
    serve(account(true));

    expect((await api.signInAgain("ann"))?.user.id).toBe("ann");
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(JSON.parse(init?.body as string)).toMatchObject({ create: false });
  });

  it.each([
    ["nobody knows them", json({ error: { code: "account_not_found" } }, 404), agreed],
    [
      "their number was never checked",
      json({ error: { code: "phone_required" } }, 403),
      [],
    ],
    ["they never finished the form", account(false), agreed],
    ["they have not agreed to the terms", account(true), agreed.slice(0, 1)],
    ["the text is newer", account(true), agreed.map((c) => ({ ...c, version: "old" }))],
    ["they withdrew", account(true), agreed.map((c) => ({ ...c, granted: false }))],
  ])("shows the form when %s", async (_why, session, consents) => {
    serve(session, consents);

    expect(await api.signInAgain("ann")).toBeNull();
  });

  it("does not take a broken server for a new person", async () => {
    serve(json({}, 500));

    await expect(api.signInAgain("ann")).rejects.toThrow();
  });
});

describe("an expired access token", () => {
  const old = tokenFor("ann", 1);
  const fresh = tokenFor("ann", 2);

  const serve = (refreshed: () => Response) =>
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith("/auth/refresh")) return refreshed();
      return bearerOf(init) === fresh
        ? json({ items: [], next_cursor: null })
        : expired();
    });

  it("is renewed once, however many requests find it expired", async () => {
    signInAs("ann", old);
    serve(() => json({ access_token: fresh, user: { id: "ann" } }));

    await Promise.all([api.listThreads(old), api.search(old, "x"), api.listThreads(old)]);

    expect(refreshCalls()).toBe(1);
    expect(storage.get(SESSION_KEY)).toContain(fresh);
  });

  it("ends the session when it cannot be renewed", async () => {
    signInAs("ann", old);
    serve(expired);

    await expect(api.listThreads(old)).rejects.toMatchObject({ status: 401 });
  });

  it("does not end the session when the server is only briefly down", async () => {
    signInAs("ann", old);
    serve(() => json({}, 503));

    await expect(api.listThreads(old)).rejects.toMatchObject({ status: 503 });
  });

  it("does not bring back a session that was signed out meanwhile", async () => {
    signInAs("ann", old);
    serve(() => {
      storage.delete(SESSION_KEY);
      return json({ access_token: fresh, user: { id: "ann" } });
    });

    await expect(api.listThreads(old)).rejects.toMatchObject({ status: 401 });
    expect(storage.has(SESSION_KEY)).toBe(false);
  });

  it("never acts as the person who signed in next", async () => {
    signInAs("ben", tokenFor("ben", 1));
    serve(() => json({ access_token: tokenFor("ben", 2), user: { id: "ben" } }));

    await expect(api.listThreads(old)).rejects.toMatchObject({ status: 401 });
    expect(fetchMock.mock.calls.map(([, init]) => bearerOf(init))).toEqual([old]);
  });
});

it("makes a test token the API can decode", async () => {
  const parts = (await testIdentity().token()).split(".");
  expect(parts).toHaveLength(3);
  for (const part of parts) {
    expect(Buffer.from(part, "base64url").toString("base64url")).toBe(part);
  }
});

describe("sending a message", () => {
  const token = tokenFor("ann", 1);
  const sentIds = () =>
    fetchMock.mock.calls.map(
      ([, init]) => JSON.parse(init.body as string).client_message_id as string,
    );

  it("keeps its id when it is sent again after a failure, and only then", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("network"));
    fetchMock.mockImplementation(async () => json({}, 202));

    await expect(api.send(token, "t1", "yes")).rejects.toThrow();
    await api.send(token, "t1", "yes");
    await api.send(token, "t1", "yes");

    const [failed, retried, saidAgain] = sentIds();
    expect(retried).toBe(failed);
    expect(saidAgain).not.toBe(retried);
  });

  it("does not carry the id of a failed message into another chat", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("network"));
    fetchMock.mockImplementation(async () => json({}, 202));

    await expect(api.send(token, "t1", "yes")).rejects.toThrow();
    await api.send(token, "t2", "yes");

    const [first, second] = sentIds();
    expect(second).not.toBe(first);
  });
});

describe("signing out", () => {
  it("ends the session on the server even when the access token has expired", async () => {
    const old = tokenFor("ann", 1);
    const fresh = tokenFor("ann", 2);
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith("/auth/refresh")) return json({ access_token: fresh });
      return bearerOf(init) === fresh ? json({ revoked: 1 }) : expired();
    });

    await api.logout(old);

    expect(fetchMock.mock.lastCall?.[0]).toMatch(/\/auth\/logout$/);
  });
});

describe("streamReply", () => {
  const token = tokenFor("ann", 1);
  const events = (...frames: string[]) => new Response(frames.join(""));

  const read = () =>
    new Promise<{ text: string; end: string }>((resolve) => {
      let text = "";
      streamReply(token, "/v1/threads/t/stream?message_id=m", {
        onDelta: (delta) => (text += delta),
        onDone: () => resolve({ text, end: "done" }),
        onError: (message) => resolve({ text, end: message }),
      });
    });

  it("resumes a dropped connection from the last event it saw", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(events('id: 7-0\nevent: delta\ndata: {"text":"one "}\n\n'))
      .mockRejectedValueOnce(new TypeError("network"))
      .mockResolvedValueOnce(
        events(
          'id: 8-0\nevent: delta\ndata: {"text":"two"}\n\n',
          "id: 9-0\nevent: done\ndata: {}\n\n",
        ),
      );

    const reply = read();
    await vi.runAllTimersAsync();

    expect(await reply).toEqual({ text: "one two", end: "done" });
    expect(fetchMock.mock.lastCall?.[1].headers).toMatchObject({
      "Last-Event-ID": "7-0",
    });
  });

  it("gives up after a while and says so", async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValue(new TypeError("network"));

    const reply = read();
    await vi.runAllTimersAsync();

    expect((await reply).end).toMatch(/Connection lost/);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it("does not repeat a request the server refused", async () => {
    fetchMock.mockResolvedValue(json({}, 404));

    expect((await read()).end).toBe("Stream failed (404)");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
