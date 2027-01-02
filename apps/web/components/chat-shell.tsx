"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import {
  ApiError,
  SESSION_KEY,
  api,
  readSession,
  streamReply,
  type Message,
  type StoredSession,
  type Thread,
} from "@/lib/client";
import { asPage, saveFile } from "@/lib/export";
import { googleIdentity, type FirebaseSettings } from "@/lib/google";
import { forgetTestIdentity, testIdentity, type Identity } from "@/lib/identity";
import { LANGUAGES, type Language } from "@/lib/language";
import { forgetPlace } from "@/lib/weather";
import { AccountMenu } from "@/components/account-menu";
import { Gate, type Registration } from "@/components/gate";
import { Composer } from "@/components/composer";
import { DeleteAccount } from "@/components/delete-account";
import { Feedback, NO_FEEDBACK } from "@/components/feedback";
import { MessageList } from "@/components/message-list";
import { MyMemory } from "@/components/my-memory";
import { MyProfile } from "@/components/my-profile";
import { Sidebar } from "@/components/sidebar";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";
import { SearchOverlay } from "@/components/search-overlay";
import { Splash } from "@/components/splash";

/**
 * The chat surface, thrown away and built anew each time someone signs out.
 *
 * Everything on screen is somebody's private conversation. Starting over leaves no list to
 * forget to clear, and no late response that could put one back in front of the next person.
 */
export function ChatShell({ firebase }: { firebase: FirebaseSettings | null }) {
  const [begun, setBegun] = useState(false);
  const [visit, setVisit] = useState({ number: 0, erased: false });
  const startOver = useCallback(
    (erased: boolean) => setVisit(({ number }) => ({ number: number + 1, erased })),
    [],
  );
  if (!begun) return <Splash onBegin={() => setBegun(true)} />;
  return (
    <Shell
      key={visit.number}
      firebase={firebase}
      erased={visit.erased}
      onSignedOut={startOver}
    />
  );
}

/** The API takes no more in one message. */
const MESSAGE_LENGTH = 32_000;

/**
 * State lives here rather than in a store: there is one screen, and the only genuinely
 * moving part is a single in-flight reply. `streaming` holds the id of the assistant row
 * being written, which is what tells the composer to offer Stop instead of Send.
 */
function Shell({
  firebase,
  erased,
  onSignedOut,
}: {
  /** Null means the test sign-in. */
  firebase: FirebaseSettings | null;
  /** The visit before this one ended with deleting the account. */
  erased: boolean;
  onSignedOut: (erased: boolean) => void;
}) {
  // The server only ever draws the opening screen, so there is a localStorage to read here.
  const [session, setSession] = useState(readSession);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [threads, setThreads] = useState<Thread[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [language, setLanguage] = useState<Language | null>();

  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [deleting, setDeleting] = useState<Thread | null>(null);
  /** What was opened from the account menu. */
  const [dialog, setDialog] = useState<"profile" | "memory" | "feedback" | "leave">();
  const [feedback, setFeedback] = useState(NO_FEEDBACK);

  // Aborts the reader, not the generation. Stopping is a separate, explicit API call —
  // closing a laptop lid should not discard an answer that is already being paid for.
  const abortRef = useRef<(() => void) | null>(null);
  useEffect(() => () => abortRef.current?.(), []);

  // Goes up whenever the transcript on screen is replaced or added to. A response that was
  // asked for before the latest change belongs to something no longer shown.
  const viewRef = useRef(0);

  /** Leave whatever is on screen. A reply being written carries on, on the server. */
  const leaveThread = useCallback(() => {
    abortRef.current?.();
    abortRef.current = null;
    setStreaming(null);
    setNotice(null);
    viewRef.current++;
  }, []);

  // ── screen ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!session) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      setSearching(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session]);

  // Turning a tablet on its side makes the drawer a column, with nothing behind it to block.
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 48rem)");
    const close = () => setMenuOpen(false);
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);

  const forgetSession = useCallback(
    (accountErased = false) => {
      localStorage.removeItem(SESSION_KEY);
      forgetPlace();
      onSignedOut(accountErased);
    },
    [onSignedOut],
  );

  const signOut = useCallback(() => {
    // Best effort: with no connection, this browser still has to let go of the chat.
    if (session) void api.logout(session.token).catch(() => undefined);
    forgetSession();
  }, [session, forgetSession]);

  /** Somebody else is at the keyboard, so they must not be given the same account. */
  const notYou = useCallback(() => {
    forgetTestIdentity();
    signOut();
  }, [signOut]);

  const enter = useCallback((next: StoredSession) => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    setSession(next);
  }, []);

  /** Resolves to whoever still has to sign up. */
  const signIn = useCallback(async (): Promise<Identity | null> => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const identity = firebase ? await googleIdentity(firebase) : testIdentity();
      if (!identity) return null;
      const known = await api.signInAgain(await identity.token());
      if (!known) return identity;
      enter({ token: known.access_token, user: known.user });
    } catch (caught) {
      setAuthError(caught instanceof Error ? caught.message : "Could not sign in.");
    } finally {
      setSigningIn(false);
    }
    return null;
  }, [firebase, enter]);

  const register = useCallback(
    async (registration: Registration) => {
      setSigningIn(true);
      setAuthError(null);
      try {
        const response = await api.signIn(await registration.identity.token());
        const next = { token: response.access_token, user: response.user };

        // Before anything about the person is stored, and nobody gets in without it.
        await api.acceptLegal(next.token);

        // The gate collected more than a token can carry. Persisting it here means the
        // first greeting already uses the right name.
        const profile = await api.updateProfile(next.token, {
          full_name: `${registration.firstName} ${registration.lastName}`,
          preferred_name: registration.preferredName,
          gender: registration.gender,
          date_of_birth: registration.dateOfBirth,
        });
        next.user = { ...next.user, preferred_name: profile.preferred_name };

        enter(next);
      } catch (caught) {
        setAuthError(caught instanceof Error ? caught.message : "Could not sign in.");
      } finally {
        setSigningIn(false);
      }
    },
    [enter],
  );

  // Bella tells the time by the zone in the profile. Sent on every visit, because another
  // device may have set it to somewhere else since the last one.
  useEffect(() => {
    if (!session) return;
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    api.updateProfile(session.token, { timezone: timeZone }).catch(() => undefined);
  }, [session]);

  /** The client has already tried to renew the session, so a 401 means sign in again. */
  const handle = useCallback(
    (caught: unknown) => {
      if (caught instanceof ApiError && caught.status === 401) {
        forgetSession();
        return;
      }
      setNotice(caught instanceof Error ? caught.message : "Something went wrong.");
    },
    [forgetSession],
  );

  // ── account ────────────────────────────────────────────────────────────────
  const closeDialog = useCallback(() => {
    setDialog(undefined);
    // The menu that led to it has closed, and took the button that was pressed along.
    requestAnimationFrame(() => document.getElementById("open-account")?.focus());
  }, []);

  const rename = useCallback(
    (preferred_name: string | null) => {
      // As stored, because the token in there may have been renewed since.
      const current = readSession();
      if (current) enter({ ...current, user: { ...current.user, preferred_name } });
    },
    [enter],
  );

  // Without an answer the button stays away, because it would show a guess.
  useEffect(() => {
    if (session) api.readLanguage(session.token).then(setLanguage, () => undefined);
  }, [session]);

  const pickLanguage = useCallback(
    async (next: Language | null) => {
      if (!session) return;
      setLanguage(next);
      try {
        await api.pickLanguage(session.token, next);
        setNotice(
          next ? (
            <span lang={next}>{LANGUAGES[next].line}</span>
          ) : (
            "From now on I’ll reply in the language you write in."
          ),
        );
      } catch (caught) {
        setLanguage(language);
        handle(caught);
      }
    },
    [session, language, handle],
  );

  const downloadData = useCallback(async () => {
    if (!session) return;
    const page = asPage(await api.exportData(session.token));
    const today = new Date().toLocaleDateString("en-CA");
    saveFile(`bella-my-data-${today}.html`, page);
  }, [session]);

  const deleteAccount = useCallback(async () => {
    if (!session) return;
    await api.deleteAccount(session.token);
    forgetTestIdentity();
    forgetSession(true);
  }, [session, forgetSession]);

  // ── threads ────────────────────────────────────────────────────────────────
  const refreshThreads = useCallback(async () => {
    if (!session) return;
    try {
      setThreads((await api.listThreads(session.token)).items);
    } catch (caught) {
      handle(caught);
    }
  }, [session, handle]);

  useEffect(() => {
    void refreshThreads();
  }, [refreshThreads]);

  /** Show the stored messages, and return them unless the reader has moved on. */
  const reloadMessages = useCallback(
    async (id: string): Promise<Message[] | null> => {
      if (!session) return null;
      const view = viewRef.current;
      try {
        const { items } = await api.listMessages(session.token, id);
        if (viewRef.current !== view) return null;
        setMessages(items);
        return items;
      } catch (caught) {
        handle(caught);
        return null;
      }
    },
    [session, handle],
  );

  const newThread = useCallback(async () => {
    if (!session) return;
    const view = viewRef.current;
    try {
      const thread = await api.createThread(session.token);
      setThreads((current) => [thread, ...current]);
      if (viewRef.current !== view) return;
      leaveThread();
      setThreadId(thread.id);
      setMessages([]);
    } catch (caught) {
      handle(caught);
    }
  }, [session, handle, leaveThread]);

  const removeThread = useCallback(
    async (id: string) => {
      if (!session) return;
      try {
        await api.deleteThread(session.token, id);
        setThreads((current) => current.filter((thread) => thread.id !== id));
        if (threadId === id) {
          leaveThread();
          setThreadId(null);
          setMessages([]);
        }
      } catch (caught) {
        handle(caught);
      }
    },
    [session, threadId, handle, leaveThread],
  );

  // ── streaming ──────────────────────────────────────────────────────────────
  const consume = useCallback(
    (token: string, assistantId: string, streamUrl: string, activeThreadId: string) => {
      viewRef.current++;
      setStreaming(assistantId);

      abortRef.current = streamReply(token, streamUrl, {
        onDelta: (text) =>
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId
                ? { ...message, content: message.content + text, status: "streaming" }
                : message,
            ),
          ),
        onDone: () => {
          setStreaming(null);
          abortRef.current = null;
          setMessages((current) =>
            current.map((row) =>
              row.id === assistantId ? { ...row, status: "complete" } : row,
            ),
          );
          // The stored rows are authoritative: they carry the final status and the model,
          // and the server may have named the thread while the reply was being written.
          void reloadMessages(activeThreadId);
          void refreshThreads();
        },
        onError: (message) => {
          setStreaming(null);
          abortRef.current = null;
          setNotice(message);
          setMessages((current) =>
            current.map((row) =>
              row.id === assistantId ? { ...row, status: "failed" } : row,
            ),
          );
        },
      });
    },
    [reloadMessages, refreshThreads],
  );

  const openThread = useCallback(
    async (id: string) => {
      if (!session) return;
      leaveThread();
      setThreadId(id);
      const last = (await reloadMessages(id))?.at(-1);
      // Left while Bella was still answering, or before she had started.
      if (last && (last.status === "pending" || last.status === "streaming")) {
        consume(
          session.token,
          last.id,
          `/v1/threads/${id}/stream?message_id=${last.id}`,
          id,
        );
      }
    },
    [session, reloadMessages, consume, leaveThread],
  );

  const send = useCallback(
    async (content: string): Promise<boolean> => {
      if (!session) return false;
      if (content.length > MESSAGE_LENGTH) {
        const limit = MESSAGE_LENGTH.toLocaleString("en-GB");
        setNotice(`That is too long to send. Please keep it under ${limit} characters.`);
        return false;
      }
      setNotice(null);
      const view = ++viewRef.current;

      try {
        let active = threadId;
        if (!active) {
          const thread = await api.createThread(session.token);
          setThreads((current) => [thread, ...current]);
          if (viewRef.current === view) setThreadId(thread.id);
          active = thread.id;
        }

        const accepted = await api.send(session.token, active, content);
        // Another chat is open by now. This one shows the turn when it is next opened.
        if (viewRef.current !== view) return true;
        // An earlier attempt did arrive, so the turn may be on screen and answered already.
        if (accepted.idempotent_replay) {
          await openThread(active);
          return true;
        }
        const now = new Date().toISOString();

        // Both rows already exist on the server. This mirrors them locally so the screen
        // updates without waiting for a round trip.
        setMessages((current) => [
          ...current,
          {
            id: accepted.message_id,
            thread_id: active,
            seq: accepted.seq,
            role: "user",
            content,
            status: "complete",
            model: null,
            finish_reason: null,
            created_at: now,
          },
          {
            id: accepted.assistant_message_id,
            thread_id: active,
            seq: accepted.seq + 1,
            role: "assistant",
            content: "",
            status: "pending",
            model: null,
            finish_reason: null,
            created_at: now,
          },
        ]);

        consume(
          session.token,
          accepted.assistant_message_id,
          accepted.stream_url,
          active,
        );
        return true;
      } catch (caught) {
        handle(caught);
        return false;
      }
    },
    [session, threadId, consume, openThread, handle],
  );

  const stop = useCallback(async () => {
    if (!session || !threadId || !streaming) return;
    abortRef.current?.();
    abortRef.current = null;
    setStreaming(null);
    // Not reloaded: the words so far are on screen now, and reach the database only once
    // the writer has noticed that it should stop.
    setMessages((current) =>
      current.map((row) =>
        row.id === streaming ? { ...row, status: "cancelled" } : row,
      ),
    );
    try {
      await api.cancel(session.token, threadId, streaming);
    } catch (caught) {
      handle(caught);
    }
  }, [session, threadId, streaming, handle]);

  // The button stays on screen until the server has answered, so it can be clicked twice.
  const retryingRef = useRef(false);
  const regenerate = useCallback(
    async (messageId: string) => {
      if (!session || !threadId || retryingRef.current) return;
      retryingRef.current = true;
      setNotice(null);
      try {
        const accepted = await api.regenerate(session.token, threadId, messageId);
        if (!(await reloadMessages(threadId))) return;
        consume(
          session.token,
          accepted.assistant_message_id,
          accepted.stream_url,
          threadId,
        );
      } catch (caught) {
        handle(caught);
      } finally {
        retryingRef.current = false;
      }
    },
    [session, threadId, consume, reloadMessages, handle],
  );

  const renameThread = useCallback(
    async (id: string, title: string) => {
      if (!session) return;
      try {
        const updated = await api.renameThread(session.token, id, title);
        setThreads((current) =>
          current.map((thread) => (thread.id === id ? updated : thread)),
        );
      } catch (caught) {
        handle(caught);
      }
    },
    [session, handle],
  );

  const summarise = useCallback(async () => {
    if (!session || !threadId) return;
    try {
      const result = await api.summarise(session.token, threadId);
      setNotice(
        result.summary
          ? "Earlier turns have been summarised."
          : "This conversation is too short to summarise.",
      );
    } catch (caught) {
      handle(caught);
    }
  }, [session, threadId, handle]);

  // ── render ─────────────────────────────────────────────────────────────────
  if (!session)
    return (
      <>
        {erased && (
          <p role="status" className="bg-raised px-5 py-3 text-center">
            Your account and everything in it has been deleted.
          </p>
        )}
        <Gate
          firebase={firebase}
          onSignIn={signIn}
          onComplete={register}
          busy={signingIn}
          error={authError}
        />
      </>
    );

  const thread = threads.find(({ id }) => id === threadId);

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar
        threads={threads}
        activeId={threadId}
        user={session.user}
        open={menuOpen}
        hidden={sidebarHidden}
        onClose={() => setMenuOpen(false)}
        onHide={() => setSidebarHidden(true)}
        onSelect={(id) => {
          setMenuOpen(false);
          void openThread(id);
        }}
        onCreate={() => {
          setMenuOpen(false);
          void newThread();
        }}
        onDelete={setDeleting}
        onRename={renameThread}
      />

      {/* Behind the open drawer, so neither a key nor a screen reader should reach it. */}
      <main className="flex flex-1 flex-col" inert={menuOpen}>
        <Topbar
          token={session.token}
          user={session.user}
          title={thread?.title ?? "New conversation"}
          sidebarHidden={sidebarHidden}
          canSummarise={messages.length > 4}
          onOpenMenu={() => setMenuOpen(true)}
          onShowSidebar={() => {
            setSidebarHidden(false);
            requestAnimationFrame(() => document.getElementById("hide-sidebar")?.focus());
          }}
          onSearch={() => setSearching(true)}
          onSummarise={summarise}
        >
          <AccountMenu
            onProfile={() => setDialog("profile")}
            onMemory={() => setDialog("memory")}
            onFeedback={() => setDialog("feedback")}
            onSignOut={signOut}
            onSwitchAccount={notYou}
            onDownload={() => {
              downloadData().then(
                () =>
                  setNotice("Your data is in your downloads, as a page for any browser."),
                handle,
              );
            }}
            onDeleteAccount={() => setDialog("leave")}
          />
        </Topbar>

        <MessageList
          messages={messages}
          streamingId={streaming}
          userName={session.user.preferred_name}
          onRegenerate={regenerate}
          onCopy={(content) => void navigator.clipboard?.writeText(content)}
          language={language}
          onLanguage={pickLanguage}
        />

        {/* Said once when it changes. The words themselves would be read out in pieces. */}
        <p role="status" className="sr-only">
          {streaming
            ? "Bella is writing"
            : messages.at(-1)?.status === "complete" && "Bella has replied"}
        </p>

        <div role="status">
          {notice && (
            <div className="mb-2 flex items-center gap-2 px-5 text-sm text-ink-2">
              <p className="flex-1">{notice}</p>
              <button
                className="icon-btn"
                onClick={() => setNotice(null)}
                aria-label="Close this message"
              >
                <Icon name="close" />
              </button>
            </div>
          )}
        </div>

        <Composer onSend={send} onStop={stop} streaming={streaming !== null} />
      </main>

      {searching && (
        <SearchOverlay
          token={session.token}
          onClose={() => setSearching(false)}
          onOpen={(id) => {
            setSearching(false);
            void openThread(id);
          }}
        />
      )}

      {dialog === "profile" && (
        <MyProfile token={session.token} onSaved={rename} onClose={closeDialog} />
      )}
      {dialog === "memory" && <MyMemory token={session.token} onClose={closeDialog} />}
      {dialog === "feedback" && (
        <Feedback
          token={session.token}
          draft={feedback}
          onDraft={setFeedback}
          onClose={closeDialog}
        />
      )}
      {dialog === "leave" && (
        <DeleteAccount
          onDownload={downloadData}
          onDelete={deleteAccount}
          onClose={closeDialog}
        />
      )}

      {deleting && (
        <Modal
          label="Delete this conversation?"
          onClose={() => setDeleting(null)}
          className="my-auto w-[min(420px,calc(100vw-32px))] p-6"
        >
          <h2 className="text-lg font-medium">Delete this conversation?</h2>
          <p className="mt-2 text-ink-2">
            “{deleting.title}” will be gone for good. It cannot be brought back. What
            Bella remembers from it stays in My Memory.
          </p>
          <div className="mt-6 flex justify-end gap-3">
            <button className="btn btn-plain" onClick={() => setDeleting(null)}>
              Keep it
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                setDeleting(null);
                void removeThread(deleting.id).then(() => {
                  // The button that had the focus went away with its row.
                  if (document.activeElement === document.body) {
                    document.getElementById("new-conversation")?.focus();
                  }
                });
              }}
            >
              Delete
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
