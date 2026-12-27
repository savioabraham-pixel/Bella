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

  return (
    <form
      className="shrink-0 px-3 pb-[max(8px,env(safe-area-inset-bottom))] md:px-6"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-3xl border border-edge bg-raised p-2 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-gold-ink">
        <textarea
          ref={textarea}
          rows={1}
          value={value}
          placeholder="Write to Bella"
          aria-label="Message to Bella"
          enterKeyHint="send"
          className="flex-1 resize-none px-3 py-2 text-base leading-6 outline-none placeholder:text-ink-3"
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
            className="icon-btn rounded-full bg-primary text-on-primary hover:bg-primary hover:text-on-primary"
            onClick={onStop}
            aria-label="Stop"
            title="Stop"
          >
            <Icon name="stop" />
          </button>
        ) : (
          <button
            className="icon-btn rounded-full bg-primary text-on-primary hover:bg-primary hover:text-on-primary disabled:bg-transparent disabled:text-ink-3"
            disabled={!value.trim()}
            aria-label="Send"
            title="Send"
          >
            <Icon name="send" />
          </button>
        )}
      </div>
      <p className="py-2 text-center text-xs text-ink-3">
        Bella can make mistakes. Check anything important.
      </p>
    </form>
  );
}
