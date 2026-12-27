"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";

import type { Message } from "@/lib/client";
import { LANGUAGES, type Language } from "@/lib/language";
import { Icon } from "@/components/icon";
import { Seal } from "@/components/seal";

/** Through a sanitiser, because whatever a model writes must never run in this page. */
function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-bella">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

const ACTION =
  "flex min-h-7 items-center gap-1.5 rounded-md border border-line px-2 text-xs text-ink-2 transition-colors hover:bg-bubble hover:text-ink pointer-coarse:min-h-9 pointer-coarse:px-3 [&_svg]:size-3.5";

/** What Bella replies in, whatever the person writes in. */
interface LanguageChoice {
  /** Null leaves it to Bella. Undefined means that the choice is not known (yet). */
  language: Language | null | undefined;
  onLanguage: (language: Language | null) => void;
}

function LanguageButton({ language, onLanguage }: LanguageChoice) {
  if (language === undefined) return null;
  return (
    <span className="relative flex items-center text-ink-2 [&_svg]:pointer-events-none [&_svg]:absolute [&_svg]:left-2 [&_svg]:size-3.5">
      <select
        className={`${ACTION} field-sizing-content appearance-none pl-7 pointer-coarse:pl-7`}
        aria-label="Language of Bella’s replies"
        title="Bella writes in this language"
        value={language ?? ""}
        onChange={(event) => onLanguage((event.target.value || null) as Language | null)}
      >
        <option value="">Language: automatic</option>
        {Object.entries(LANGUAGES).map(([code, { name }]) => (
          <option key={code} value={code} lang={code}>
            {name}
          </option>
        ))}
      </select>
      <Icon name="globe" />
    </span>
  );
}

function Welcome({ userName, ...choice }: { userName: string | null } & LanguageChoice) {
  return (
    <div className="grid flex-1 place-content-center justify-items-center gap-6 overflow-y-auto p-6 text-center">
      <Seal size={72} />
      <div>
        <h2 className="font-display text-4xl font-medium text-balance">
          Good to see you{userName ? `, ${userName}` : ""}
        </h2>
        <p className="mt-3 text-ink-2">What would you like to talk about?</p>
      </div>
      <LanguageButton {...choice} />
    </div>
  );
}

export function MessageList({
  messages,
  streamingId,
  userName,
  onRegenerate,
  onCopy,
  ...choice
}: {
  messages: Message[];
  streamingId: string | null;
  userName: string | null;
  onRegenerate: (messageId: string) => void;
  onCopy: (content: string) => void;
} & LanguageChoice) {
  const box = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // Keep the newest words in view, until the reader scrolls up to read something else.
  const [following, setFollowing] = useState(true);
  const lastTop = useRef(0);
  const isEmpty = messages.length === 0;

  // Another conversation, or a new turn in this one.
  useEffect(() => setFollowing(true), [messages.length]);
  // The words grow, and the box shrinks when the writing field below it grows.
  useEffect(() => {
    const element = box.current;
    if (!element?.firstElementChild || !following) return;
    const observer = new ResizeObserver(() =>
      element.scrollTo({ top: element.scrollHeight }),
    );
    observer.observe(element);
    observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [following, isEmpty]);

  if (isEmpty) return <Welcome userName={userName} {...choice} />;

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      <div
        ref={box}
        className="flex-1 overflow-y-auto px-3 py-5 md:px-5"
        onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
          const atEnd = scrollHeight - scrollTop - clientHeight < 4;
          const wentUp = scrollTop < lastTop.current;
          lastTop.current = scrollTop;
          setFollowing((current) => atEnd || (current && !wentUp));
        }}
      >
        <div className="flex flex-col gap-4">
          {messages.map((message, index) => {
            const isLast = index === messages.length - 1;
            const isBlank = !message.content.trim();
            // A superseded attempt stays in the transcript but is not what the reader is
            // looking at. The last one is: stopped before its first word, it can be retried.
            if (
              message.role === "assistant" &&
              message.status === "cancelled" &&
              isBlank &&
              !isLast
            ) {
              return null;
            }

            const isUser = message.role === "user";
            const isStreaming = message.id === streamingId;
            const thinking =
              !isUser && isBlank && ["pending", "streaming"].includes(message.status);
            // The server refuses any other: a new attempt goes at the end of the chat.
            const canRetry =
              isLast &&
              !isUser &&
              !isStreaming &&
              ["complete", "failed", "cancelled"].includes(message.status);

            const copy = !isBlank && !isStreaming && (
              <button
                className={ACTION}
                onClick={() => {
                  onCopy(message.content);
                  setCopied(message.id);
                }}
              >
                <Icon name={copied === message.id ? "check" : "copy"} />
                {copied === message.id ? "Copied" : "Copy"}
              </button>
            );

            const wrap =
              "flex max-w-[min(85%,48rem)] flex-col gap-1 md:max-w-[min(72%,48rem)]";
            const bubble = "rounded-2xl px-4 py-2.5 text-[0.9375rem]";

            if (isUser) {
              return (
                <article
                  key={message.id}
                  className="flex flex-row-reverse items-end gap-2.5"
                >
                  <h2 className="sr-only">You</h2>
                  <span
                    aria-hidden
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-you font-display font-semibold text-on-you"
                  >
                    {(userName ?? "You").slice(0, 1).toUpperCase()}
                  </span>
                  <div className={`${wrap} items-end`}>
                    <p
                      className={`${bubble} rounded-br-sm bg-mark wrap-anywhere whitespace-pre-wrap text-on-mark shadow-md`}
                    >
                      {message.content}
                    </p>
                    {copy}
                  </div>
                </article>
              );
            }

            return (
              <article key={message.id} className="flex items-end gap-2.5">
                <h2 className="sr-only">Bella</h2>
                <Seal size={32} small thinking={thinking || isStreaming} />
                <div className={wrap}>
                  <div
                    className={`${bubble} rounded-bl-sm border border-gold/35 bg-bubble wrap-break-word`}
                  >
                    {thinking ? (
                      <p className="text-ink-2">Bella is thinking…</p>
                    ) : isBlank && message.status === "cancelled" ? (
                      <p className="text-ink-2">
                        You stopped this reply before it began.
                      </p>
                    ) : isBlank ? (
                      <p className="text-danger">
                        That reply did not finish. Your message is saved, so you can ask
                        again.
                      </p>
                    ) : (
                      <Markdown>{message.content}</Markdown>
                    )}
                  </div>

                  {!thinking && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {copy}
                      {canRetry && (
                        <button
                          className={ACTION}
                          onClick={() => onRegenerate(message.id)}
                        >
                          <Icon name="retry" />
                          Try again
                        </button>
                      )}
                      {isLast && <LanguageButton {...choice} />}
                      {message.status === "cancelled" && !isBlank && (
                        <span className="px-1 text-xs text-ink-2">Stopped</span>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {!following && (
        <button
          className="btn btn-plain absolute bottom-4 left-1/2 min-h-10 -translate-x-1/2 rounded-full px-4 text-sm whitespace-nowrap shadow-md"
          onClick={() => setFollowing(true)}
        >
          <Icon name="down" />
          Newest message
        </button>
      )}
    </div>
  );
}
