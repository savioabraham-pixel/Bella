"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";

import type { Message } from "@/lib/client";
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
  "flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-sm text-ink-3 hover:bg-panel hover:text-ink pointer-coarse:min-h-11";

function Welcome({ userName }: { userName: string | null }) {
  const today = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());

  return (
    <div className="grid flex-1 place-content-center justify-items-center gap-6 overflow-y-auto p-6 text-center">
      <Seal size={72} />
      <div>
        <h2 className="font-display text-4xl font-medium text-balance">
          Good to see you{userName ? `, ${userName}` : ""}
        </h2>
        <p className="mt-3 text-ink-2">{today}</p>
      </div>
    </div>
  );
}

export function MessageList({
  messages,
  streamingId,
  userName,
  onRegenerate,
  onCopy,
}: {
  messages: Message[];
  streamingId: string | null;
  userName: string | null;
  onRegenerate: (messageId: string) => void;
  onCopy: (content: string) => void;
}) {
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

  if (isEmpty) return <Welcome userName={userName} />;

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      <div
        ref={box}
        className="flex-1 overflow-y-auto px-3 py-8 [scrollbar-gutter:stable_both-edges]"
        onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
          const atEnd = scrollHeight - scrollTop - clientHeight < 4;
          const wentUp = scrollTop < lastTop.current;
          lastTop.current = scrollTop;
          setFollowing((current) => atEnd || (current && !wentUp));
        }}
      >
        <div className="mx-auto flex max-w-3xl flex-col gap-8">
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

            if (isUser) {
              return (
                <article
                  key={message.id}
                  className="group relative flex max-w-[85%] flex-col items-end self-end"
                >
                  <h2 className="sr-only">You</h2>
                  <p className="rounded-2xl rounded-br-md bg-bubble px-4 py-2.5 wrap-anywhere whitespace-pre-wrap">
                    {message.content}
                  </p>
                  <div className="absolute top-full opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:static pointer-coarse:opacity-100">
                    {copy}
                  </div>
                </article>
              );
            }

            return (
              <article key={message.id} className="flex gap-4">
                <h2 className="sr-only">Bella</h2>
                <Seal size={32} thinking={thinking || isStreaming} />
                <div className="flex-1 pt-1 wrap-break-word">
                  {thinking ? (
                    <p className="text-ink-2">Bella is thinking…</p>
                  ) : isBlank && message.status === "cancelled" ? (
                    <p className="text-ink-2">You stopped this reply before it began.</p>
                  ) : isBlank ? (
                    <p className="text-danger">
                      That reply did not finish. Your message is saved, so you can ask
                      again.
                    </p>
                  ) : (
                    <Markdown>{message.content}</Markdown>
                  )}

                  {!thinking && (
                    <div className="mt-2 -ml-2 flex items-center gap-1">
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
                      {message.status === "cancelled" && !isBlank && (
                        <span className="px-2 text-sm text-ink-3">Stopped</span>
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
