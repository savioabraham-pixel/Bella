/**
 * Bella's mark: gold on the opening screens, and in the chat navy with a gold letter. A ring
 * runs around it while she is thinking.
 */
export function Seal({
  size,
  small = false,
  thinking = false,
}: {
  size: number;
  /** The version for the chat. */
  small?: boolean;
  thinking?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={`relative grid shrink-0 place-items-center rounded-full font-display font-semibold select-none ${
        small ? "bg-mark text-on-mark ring-1 ring-gold/50" : "bg-gold text-navy"
      }`}
      style={{ width: size, height: size, fontSize: size * 0.5, lineHeight: 1 }}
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
