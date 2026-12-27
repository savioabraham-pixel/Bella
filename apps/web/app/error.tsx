"use client";

import { useEffect } from "react";

/**
 * Error boundary for the app segment.
 *
 * A React tree that throws during render unmounts itself, and the result is a blank page —
 * indistinguishable from a server that never answered. This puts the actual failure on
 * screen instead, because "nothing happened" is the least debuggable bug report there is.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Bella failed to render:", error);
  }, [error]);

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="w-full max-w-lg">
        <h1 className="font-display text-4xl font-medium">Something broke</h1>
        <p className="mt-2 mb-6 text-ink-2">
          This page could not be shown. The details below are what to report.
        </p>

        <pre className="mb-6 max-h-64 overflow-auto rounded-xl bg-panel p-4 text-sm whitespace-pre-wrap">
          {error.message}
          {error.digest ? `\n\ndigest: ${error.digest}` : ""}
          {error.stack ? `\n\n${error.stack}` : ""}
        </pre>

        <div className="flex flex-wrap gap-3">
          <button onClick={reset} className="btn btn-primary">
            Try again
          </button>
          <button
            onClick={() => {
              localStorage.removeItem("bella.session");
              location.reload();
            }}
            className="btn btn-plain"
          >
            Sign out and reload
          </button>
        </div>
      </div>
    </main>
  );
}
