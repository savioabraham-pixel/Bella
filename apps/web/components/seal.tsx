/**
 * Bella's mark, a gold seal. A ring runs around it while she is thinking, and it is the
 * only thing in the app that moves by itself.
 */
export function Seal({ size, thinking = false }: { size: number; thinking?: boolean }) {
  return (
    <span
      aria-hidden
      className="relative grid shrink-0 place-items-center rounded-full bg-gold font-display font-semibold text-navy select-none"
      style={{ width: size, height: size, fontSize: size * 0.58, lineHeight: 1 }}
    >
      B
      {thinking && (
        <svg
          className="absolute -inset-1 animate-spin text-gold-ink [animation-duration:1.6s]"
          viewBox="0 0 40 40"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <circle cx="20" cy="20" r="19" strokeDasharray="34 86" />
        </svg>
      )}
    </span>
  );
}
