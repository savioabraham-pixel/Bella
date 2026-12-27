"use client";

import { useRef, useState } from "react";

import { Icon } from "@/components/icon";

export function Composer({
  onSend,
  onStop,
  streaming,
}: {
  /** Resolves to false when the message did not reach the server. */
  onSend: (content: string) => Promise<boolean>;
  onStop: () => void;
  streaming: boolean;
}) {
  const [value, setValue] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);

  function grow() {
    const element = textarea.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
  }

  async function submit() {
    const trimmed = value.trim();
    if (!trimmed || streaming) return;
    setValue("");
    requestAnimationFrame(grow);
    if (await onSend(trimmed)) return;
    // Put back in front of anything typed since, so neither is lost.
    setValue((typed) => (typed ? `${trimmed}\n${typed}` : trimmed));
    requestAnimationFrame(grow);
  }

  const action = "btn btn-primary w-11 shrink-0 rounded-xl px-0";

  return (
    <form
      className="shrink-0 px-3 pt-1 pb-[max(12px,env(safe-area-inset-bottom))] md:px-5 md:pb-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="rounded-2xl border border-edge bg-page shadow-sm has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-gold-ink">
        <div className="flex items-end gap-2 p-2.5 pl-4">
          <textarea
            ref={textarea}
            rows={1}
            value={value}
            placeholder="Ask Bella anything…"
            aria-label="Message to Bella"
            enterKeyHint="send"
            className="min-h-11 flex-1 resize-none py-1.5 text-base leading-6 outline-none placeholder:text-ink-3 md:min-h-20"
            onChange={(event) => {
              setValue(event.target.value);
              grow();
            }}
            onKeyDown={(event) => {
              // Shift+Enter is a new line. While a Hindi or Bengali keyboard is still putting
              // a word together, Enter only accepts that word.
              if (
                event.key !== "Enter" ||
                event.shiftKey ||
                event.nativeEvent.isComposing
              ) {
                return;
              }
              event.preventDefault();
              void submit();
            }}
          />
          {streaming ? (
            <button
              type="button"
              className={action}
              onClick={onStop}
              aria-label="Stop"
              title="Stop"
            >
              <Icon name="stop" />
            </button>
          ) : (
            <button className={action} aria-label="Send" title="Send">
              <Icon name="send" />
            </button>
          )}
        </div>
        {/* A phone on its side needs the room for the conversation. */}
        <p className="px-4 pb-2 text-center text-xs text-ink-2 [@media(max-height:26rem)]:hidden">
          Bella may make mistakes. Always confirm important actions.
        </p>
      </div>
    </form>
  );
}
