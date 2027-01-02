"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type TouchEvent,
} from "react";

import { api, type Air, type PlaceName, type Weather } from "@/lib/client";
import {
  degrees,
  keepPlace,
  quarterOf,
  readPlace,
  skyOf,
  whereAmI,
  type Whereabouts,
} from "@/lib/weather";
import { Icon } from "@/components/icon";
import { Sky } from "@/components/sky";
import { WeatherPanel } from "@/components/weather-panel";

const PANELS = {
  you: "your name",
  place: "your location",
  weather: "the weather",
  date: "the date and time",
};
type Panel = keyof typeof PANELS;

const WIDE = "(min-width: 48rem)";

function watchWidth(changed: () => void) {
  const wide = window.matchMedia(WIDE);
  wide.addEventListener("change", changed);
  return () => wide.removeEventListener("change", changed);
}

export interface Report {
  /** Null until the person has said where. */
  place: Whereabouts | null;
  name?: PlaceName;
  weather?: Weather;
  air?: Air;
  problem?: string;
}

/** The weather at the place this browser was given, read again every quarter of an hour. */
function useWeather(token: string, now: Date) {
  // In an object, so that choosing the same place again is a new attempt.
  const [choice, setChoice] = useState(() => ({ place: readPlace() }));
  const [found, setFound] = useState<Omit<Report, "place">>({});
  const quarter = quarterOf(now);

  useEffect(() => {
    const { place } = choice;
    if (!place) return;
    let stale = false;
    const add = (news: Partial<Report>) => {
      if (!stale) setFound((current) => ({ ...current, ...news }));
    };
    const look = async () => {
      try {
        const spot = place === "here" ? await whereAmI() : place;
        if (place !== "here") add({ name: place });
        // The name and the air can take longer, or not come at all. The weather does not wait.
        else
          api.namePlace(token, spot).then(
            (name) => add({ name }),
            () => add({ name: { name: "Your location", region: "" } }),
          );
        api.air(token, spot).then(
          (air) => add({ air }),
          () => add({ air: undefined }),
        );
        add({ weather: await api.weather(token, spot), problem: undefined });
      } catch (caught) {
        add({
          problem: caught instanceof Error ? caught.message : "Something went wrong.",
        });
      }
    };
    void look();
    return () => {
      stale = true;
    };
  }, [token, choice, quarter]);

  const choose = (place: Whereabouts) => {
    keepPlace(place);
    setFound({});
    setChoice({ place });
  };
  return [{ place: choice.place, ...found }, choose] as const;
}

/** One cell, several things to read in it: arrows, a swipe or the dots, as on the old page. */
export function Glance({
  token,
  now,
  you,
}: {
  token: string;
  now: Date;
  /** Who is signed in. Takes its turn here on a phone, which has no room for it elsewhere. */
  you: ReactNode;
}) {
  const wide = useSyncExternalStore(watchWidth, () => window.matchMedia(WIDE).matches);
  const [at, setAt] = useState<Panel>("you");
  const [open, setOpen] = useState(false);
  const [report, choose] = useWeather(token, now);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const panels = (Object.keys(PANELS) as Panel[]).filter((one) => one !== "you" || !wide);
  const shown = panels.includes(at) ? at : "weather";
  const next = (step: 1 | -1): Panel =>
    panels[(panels.indexOf(shown) + step + panels.length) % panels.length] ?? shown;

  function onTouchStart(event: TouchEvent) {
    const finger = event.touches[0];
    touch.current = finger ? { x: finger.clientX, y: finger.clientY } : null;
  }

  function onTouchEnd(event: TouchEvent) {
    const finger = event.changedTouches[0];
    if (!touch.current || !finger) return;
    const x = finger.clientX - touch.current.x;
    const y = finger.clientY - touch.current.y;
    if (Math.abs(x) > 36 && Math.abs(x) > Math.abs(y) * 1.6) setAt(next(x < 0 ? 1 : -1));
  }

  const { place, name, weather, problem } = report;
  const status = problem ? "Not available" : place ? "One moment…" : "Tap to set";

  const first = "flex items-center justify-center gap-1.5 text-sm font-semibold";
  const second = "block truncate text-xs text-ink-2";
  const opener =
    "w-full rounded-lg hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)]";

  const contents: Record<Panel, ReactNode> = {
    you,
    weather: (
      <button className={opener} onClick={() => setOpen(true)} title="Weather this week">
        <span className={first}>
          {weather ? (
            <>
              <Sky code={weather.code} isDay={weather.is_day} size={22} />
              {degrees(weather.temperature)}
            </>
          ) : (
            "Weather"
          )}
        </span>
        <span className={second}>{weather ? skyOf(weather.code).words : status}</span>
      </button>
    ),
    place: (
      <button className={opener} onClick={() => setOpen(true)} title="Change the place">
        <span className={first}>
          <Icon name="pin" />
          <span className="truncate">{name?.name ?? "Location"}</span>
        </span>
        <span className={second}>{name ? name.region : status}</span>
      </button>
    ),
    date: (
      <>
        <p className={first}>
          <Icon name="calendar" />
          {now.toLocaleDateString("en-GB", {
            weekday: "short",
            day: "numeric",
            month: "short",
          })}
        </p>
        <p className="flex items-center justify-center gap-1.5 text-xs text-ink-2">
          <Icon name="clock" />
          {now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
        </p>
      </>
    ),
  };

  const arrow =
    "absolute inset-y-0 z-1 grid w-6 place-items-center text-ink-3 hover:text-ink focus-visible:-outline-offset-2";

  return (
    <>
      <div
        className="relative flex h-full w-40 shrink-0 flex-col justify-center border-line px-6 pb-1 text-center max-md:flex-1 md:border-r lg:w-48 [&_svg]:size-3.5"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <button
          className={`${arrow} left-0`}
          onClick={() => setAt(next(-1))}
          aria-label={`Show ${PANELS[next(-1)]}`}
        >
          <Icon name="left" />
        </button>
        {contents[shown]}
        <button
          className={`${arrow} right-0`}
          onClick={() => setAt(next(1))}
          aria-label={`Show ${PANELS[next(1)]}`}
        >
          <Icon name="right" />
        </button>
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-1 flex justify-center gap-1"
        >
          {panels.map((panel) => (
            <span
              key={panel}
              className={`size-1 rounded-full ${panel === shown ? "bg-gold-ink" : "bg-edge/50"}`}
            />
          ))}
        </span>
      </div>
      {open && (
        <WeatherPanel
          token={token}
          report={report}
          onChoose={choose}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
