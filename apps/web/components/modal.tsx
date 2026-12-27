"use client";

import { useEffect, useRef } from "react";

/** The browser's own dialog: it keeps the focus inside, closes on Escape and hands it back. */
export function Modal({
  label,
  onClose,
  className,
  children,
}: {
  label: string;
  onClose: () => void;
  className: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      // React mounts twice in development, so this can arrive after it was opened again.
      onClose={() => ref.current?.open || onClose()}
      onClick={(event) => event.target === event.currentTarget && onClose()}
      className={`mx-auto rounded-2xl border border-line bg-raised text-ink shadow-xl ${className}`}
    >
      {children}
    </dialog>
  );
}
