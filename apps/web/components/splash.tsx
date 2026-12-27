import { Seal } from "@/components/seal";

/** The opening screen, one button as large as the window. */
export function Splash({ onBegin }: { onBegin: () => void }) {
  return (
    <button
      className="grid min-h-dvh w-full place-content-center justify-items-center gap-7 bg-navy text-gold -outline-offset-8"
      onClick={onBegin}
    >
      <span className="animate-glow rounded-full">
        <Seal size={96} />
      </span>
      <span className="font-display text-[2.5rem] leading-tight font-semibold tracking-wide">
        Bella.ai
      </span>
      <span className="text-sm tracking-wide">Tap anywhere to begin</span>
    </button>
  );
}
