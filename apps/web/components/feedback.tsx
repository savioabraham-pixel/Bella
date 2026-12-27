"use client";

import { useState, type FormEvent } from "react";

import { api } from "@/lib/client";
import { Modal } from "@/components/modal";

const KINDS = {
  broken: "Something is broken",
  improve: "Make this better",
  idea: "New idea",
  praise: "I love this",
};

/** The API stores no longer ones. */
const FEEDBACK_LENGTH = 5_000;

export const NO_FEEDBACK = { kind: "", text: "" };

export function Feedback({
  token,
  draft,
  onDraft,
  onClose,
}: {
  token: string;
  /** Kept outside, so that a click next to the dialog does not cost anybody their words. */
  draft: typeof NO_FEEDBACK;
  onDraft: (draft: typeof NO_FEEDBACK) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setReference((await api.sendFeedback(token, draft.kind, draft.text)).reference);
      onDraft(NO_FEEDBACK);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      label="Send feedback"
      onClose={onClose}
      className="my-auto w-[min(480px,calc(100vw-24px))] p-6"
    >
      {reference ? (
        <>
          <h2
            // The button that had the focus is gone.
            ref={(heading) => heading?.focus()}
            tabIndex={-1}
            className="font-display text-2xl font-semibold outline-none"
          >
            Thank you, your feedback is saved
          </h2>
          <p className="mt-4 text-sm text-ink-2">Your reference</p>
          <p className="text-xl font-medium tabular-nums">{reference}</p>
          <p className="mt-3 text-ink-2">
            Keep it in case you want to ask about this later. If there is an answer, it
            comes to your email address.
          </p>
          <div className="mt-6 flex justify-end">
            <button className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={submit}>
          <h2 className="font-display text-2xl font-semibold">Send feedback</h2>
          <fieldset className="mt-4">
            <legend className="mb-2 text-sm font-medium">What is it about?</legend>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(KINDS).map(([value, text]) => (
                <label
                  key={value}
                  className="relative flex min-h-11 items-center rounded-lg border border-edge px-3 py-2 text-sm has-checked:border-mark has-checked:bg-mark has-checked:font-medium has-checked:text-on-mark has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gold-ink"
                >
                  <input
                    type="radio"
                    name="kind"
                    required
                    className="sr-only"
                    checked={draft.kind === value}
                    onChange={() => onDraft({ ...draft, kind: value })}
                  />
                  {text}
                </label>
              ))}
            </div>
          </fieldset>
          <label htmlFor="feedback-text" className="mt-5 mb-2 block text-sm font-medium">
            Your feedback
          </label>
          <textarea
            id="feedback-text"
            className="field resize-y py-2.5"
            rows={5}
            required
            maxLength={FEEDBACK_LENGTH}
            value={draft.text}
            onChange={(event) => onDraft({ ...draft, text: event.target.value })}
          />
          <p className="mt-2 text-sm text-ink-2">
            It goes to the person who runs Bella, by email, with your name and email
            address. Your conversations are not sent along.
          </p>
          {error && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {error}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" className="btn btn-plain" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={busy || !draft.text.trim()}>
              {busy ? "One moment…" : "Send"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
