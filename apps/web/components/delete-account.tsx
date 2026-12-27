"use client";

import { useState } from "react";

import { Modal } from "@/components/modal";

export function DeleteAccount({
  onDownload,
  onDelete,
  onClose,
}: {
  onDownload: () => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Said here, because the page behind the dialog is out of sight. */
  async function attempt(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      label="Delete your account?"
      onClose={onClose}
      className="my-auto w-[min(460px,calc(100vw-32px))] p-6"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void attempt(onDelete);
        }}
      >
        <h2 className="text-lg font-medium">Delete your account?</h2>
        <p className="mt-2 text-ink-2">
          Your details, all your conversations and what Bella remembers will be gone at
          once. Nobody can bring them back, and Bella will not know you any more.
        </p>
        <button
          type="button"
          className="btn btn-plain mt-4 w-full"
          disabled={busy}
          onClick={() => attempt(() => onDownload().then(() => setSaved(true)))}
        >
          Download my data first
        </button>
        <p role="status" className="mt-2 text-sm text-ink-2">
          {saved && "Your data is in your downloads."}
        </p>
        <label className="mt-3 flex items-start gap-3">
          <input
            type="checkbox"
            required
            className="mt-0.5 size-5 shrink-0 accent-gold-ink"
          />
          I understand that this cannot be undone
        </label>
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" className="btn btn-plain" onClick={onClose}>
            Keep my account
          </button>
          <button className="btn btn-danger" disabled={busy}>
            {busy ? "One moment…" : "Delete my account"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
