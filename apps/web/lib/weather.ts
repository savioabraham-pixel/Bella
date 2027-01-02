import type { Place, Spot } from "@/lib/client";

/** Weather codes of the WMO, in the words a person would use, and the picture to go with them. */
const SKIES: Record<number, { words: string; icon: string }> = {
  0: { words: "Clear", icon: "clear" },
  1: { words: "Mostly clear", icon: "partly-cloudy" },
  2: { words: "Partly cloudy", icon: "partly-cloudy" },
  3: { words: "Overcast", icon: "overcast" },
  45: { words: "Fog", icon: "mist" },
  48: { words: "Freezing fog", icon: "mist" },
  51: { words: "Light drizzle", icon: "rain" },
  53: { words: "Drizzle", icon: "rain" },
  55: { words: "Heavy drizzle", icon: "rain" },
  56: { words: "Freezing drizzle", icon: "rain" },
  57: { words: "Freezing drizzle", icon: "rain" },
  61: { words: "Light rain", icon: "rain" },
  63: { words: "Rain", icon: "rain" },
  65: { words: "Heavy rain", icon: "rain" },
  66: { words: "Freezing rain", icon: "rain" },
  67: { words: "Freezing rain", icon: "rain" },
  71: { words: "Light snow", icon: "snow" },
  73: { words: "Snow", icon: "snow" },
  75: { words: "Heavy snow", icon: "snow" },
  77: { words: "Snow grains", icon: "snow" },
  80: { words: "Light showers", icon: "showers" },
  81: { words: "Showers", icon: "showers" },
  82: { words: "Heavy showers", icon: "showers" },
  85: { words: "Snow showers", icon: "snow" },
  86: { words: "Heavy snow showers", icon: "snow" },
  95: { words: "Thunderstorm", icon: "thunder" },
  96: { words: "Thunder and hail", icon: "thunder" },
  97: { words: "Heavy thunderstorm", icon: "thunder" },
  99: { words: "Thunder and hail", icon: "thunder" },
};

/** What the sky looks like. A code nobody has heard of gets a plain cloud and no words. */
export function skyOf(code: number | null) {
  return SKIES[code ?? -1] ?? { words: "", icon: "overcast" };
}

export const degrees = (celsius: number | null) =>
  // `|| 0` because a little under zero would round to "-0".
  celsius === null ? "–" : `${Math.round(celsius) || 0}°`;

/** "here" means wherever this device is. Only the wish is kept, not the position. */
export type Whereabouts = Place | "here";

const KEY = "bella.place";

export function readPlace(): Whereabouts | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as Whereabouts | null;
  } catch {
    forgetPlace();
    return null;
  }
}

export function keepPlace(place: Whereabouts): void {
  localStorage.setItem(KEY, JSON.stringify(place));
}

/** When somebody signs out: the next person at this browser may live elsewhere. */
export function forgetPlace(): void {
  localStorage.removeItem(KEY);
}

const QUARTER_MS = 15 * 60 * 1000;

/** Goes up every quarter of an hour, which is how often there is something new to read. */
export const quarterOf = (now: Date) => Math.floor(now.getTime() / QUARTER_MS);

/** Two decimals is about a kilometre. The exact position does not leave the device. */
const round = (degree: number) => Math.round(degree * 100) / 100;

/** Where this device is. The browser asks the person first. */
export function whereAmI(): Promise<Spot> {
  return new Promise((resolve, reject) => {
    const fail = (error?: GeolocationPositionError) =>
      reject(
        new Error(
          error?.code === 1
            ? "Your browser does not let Bella see where you are. Allow it in the browser’s settings for this site, or search for your town."
            : "Your device could not tell where it is. Try again, or search for your town.",
        ),
      );
    // Browsers leave it out on a page without HTTPS.
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({ latitude: round(coords.latitude), longitude: round(coords.longitude) }),
      fail,
      { timeout: 10_000, maximumAge: QUARTER_MS },
    );
  });
}

// The times in a forecast are the clock of the place. Read as UTC and written as UTC, so that
// the zone of this device never moves them.
const asWritten = (time: string) => new Date(time.length > 10 ? `${time}Z` : time);

export const clockOf = (time: string) =>
  asWritten(time).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });

export const dayOf = (date: string) =>
  asWritten(date).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
