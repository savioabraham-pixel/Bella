"use client";

import { useRef, useState, type FormEvent } from "react";

import { api, type Air, type Place, type Weather } from "@/lib/client";
import { airOf, clockOf, dayOf, degrees, skyOf, type Whereabouts } from "@/lib/weather";
import type { Report } from "@/components/glance";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";
import { Sky } from "@/components/sky";

const percent = (value: number | null) => (value === null ? "–" : `${value}%`);

function Now({ weather }: { weather: Weather }) {
  const today = weather.days[0];
  const facts = [
    ["Feels like", degrees(weather.feels_like)],
    ["Chance of rain", percent(today?.rain_chance ?? null)],
    ["Humidity", percent(weather.humidity)],
    [
      "Wind",
      weather.wind_speed === null ? "–" : `${Math.round(weather.wind_speed)} km/h`,
    ],
    ["Sunrise", today?.sunrise ? clockOf(today.sunrise) : "–"],
    ["Sunset", today?.sunset ? clockOf(today.sunset) : "–"],
  ];
  return (
    <>
      <div className="mt-4 flex items-center gap-4">
        <Sky code={weather.code} isDay={weather.is_day} size={72} />
        <div>
          <p className="font-display text-5xl leading-none font-semibold">
            {degrees(weather.temperature)}C
          </p>
          <p className="mt-1 font-medium">{skyOf(weather.code).words}</p>
          {today && (
            <p className="text-sm text-ink-2">
              High {degrees(today.high)}, low {degrees(today.low)}
            </p>
          )}
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-2">
        {facts.map(([name, value]) => (
          <div key={name} className="rounded-lg border border-line px-3 py-2">
            <dt className="text-xs text-ink-2">{name}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const DOTS = ["", "bg-air-1", "bg-air-2", "bg-air-3", "bg-air-4", "bg-air-5"];

function AirQuality({ air }: { air: Air }) {
  const { level, words, advice, limit } = airOf(air);
  return (
    <div className="mt-2 flex items-center gap-3 rounded-lg border border-line px-3 py-2">
      <span aria-hidden className={`size-3 shrink-0 rounded-full ${DOTS[level]}`} />
      <div>
        <p className="font-medium">Air quality: {words}</p>
        <p className="text-xs text-ink-2">
          {advice} Particles over the last 24 hours: {limit}.
        </p>
      </div>
    </div>
  );
}

function Week({ weather }: { weather: Weather }) {
  const thisHour = weather.time.slice(0, 13);
  return (
    <div className="mt-5">
      <h3 className="text-sm font-medium">The week</h3>
      <p className="text-xs text-ink-2">Open a day to see its hours.</p>
      <div className="mt-2 divide-y divide-line border-y border-line">
        {weather.days.map((day, index) => (
          <details key={day.date} name="weather-day">
            <summary className="flex min-h-11 items-center gap-3 py-1 text-sm">
              <span className="w-24 font-medium">
                {index === 0 ? "Today" : dayOf(day.date)}
              </span>
              <Sky code={day.code} size={28} />
              <span className="flex-1 truncate text-ink-2">{skyOf(day.code).words}</span>
              {!!day.rain_chance && (
                <span className="text-xs text-ink-2 tabular-nums">
                  <span className="sr-only">Chance of rain </span>
                  {percent(day.rain_chance)}
                </span>
              )}
              <span className="w-16 text-end font-medium tabular-nums">
                {degrees(day.high)} / {degrees(day.low)}
              </span>
            </summary>
            <ol
              // A keyboard can only scroll what it can reach.
              tabIndex={0}
              aria-label={`Hours of ${index === 0 ? "today" : dayOf(day.date)}`}
              className="flex gap-4 overflow-x-auto pt-1 pb-3 text-center text-xs"
            >
              {day.hours
                .filter((hour) => hour.time.slice(0, 13) >= thisHour)
                .map((hour) => (
                  <li key={hour.time} className="flex shrink-0 flex-col items-center">
                    <span className="text-ink-2 tabular-nums">{clockOf(hour.time)}</span>
                    <Sky code={hour.code} isDay={hour.is_day} size={28} />
                    <span className="sr-only">{skyOf(hour.code).words}</span>
                    <span className="text-sm font-medium">
                      {degrees(hour.temperature)}
                    </span>
                    <span className="text-ink-2 tabular-nums">
                      <span className="sr-only">Chance of rain </span>
                      {percent(hour.rain_chance)}
                    </span>
                  </li>
                ))}
            </ol>
          </details>
        ))}
      </div>
    </div>
  );
}

function PlacePicker({
  token,
  here,
  onChoose,
}: {
  token: string;
  /** Showing the weather where the person is already. */
  here: boolean;
  onChoose: (place: Whereabouts) => void;
}) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [status, setStatus] = useState("");

  async function search(event: FormEvent) {
    event.preventDefault();
    setPlaces([]);
    setStatus("Searching…");
    try {
      const { items } = await api.findPlaces(token, query);
      setPlaces(items);
      setStatus(items.length ? "" : "No place with that name was found.");
    } catch (caught) {
      setStatus(caught instanceof Error ? caught.message : "Something went wrong.");
    }
  }

  return (
    <div className="mt-5">
      <form onSubmit={search}>
        <label htmlFor="place-search" className="mb-2 block text-sm font-medium">
          Town or city
        </label>
        <div className="flex gap-2">
          <input
            id="place-search"
            className="field flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            minLength={2}
            maxLength={100}
            autoComplete="off"
            required
          />
          <button className="btn btn-plain">Search</button>
        </div>
      </form>
      <p role="status" className="mt-2 text-sm text-ink-2 empty:hidden">
        {status}
      </p>
      <ul className="mt-1">
        {places.map((place) => (
          <li key={`${place.latitude} ${place.longitude}`}>
            <button className="menu-item" onClick={() => onChoose(place)}>
              <Icon name="pin" />
              <span className="truncate">
                {place.name}
                {place.region && <span className="text-ink-2">, {place.region}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!here && (
        <button className="btn btn-plain mt-3 w-full" onClick={() => onChoose("here")}>
          <Icon name="pin" />
          Use my location
        </button>
      )}
    </div>
  );
}

const credit = "underline underline-offset-2";

export function WeatherPanel({
  token,
  report: { place, name, weather, air, problem },
  onChoose,
  onClose,
}: {
  token: string;
  report: Report;
  onChoose: (place: Whereabouts) => void;
  onClose: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [choices, setChoices] = useState(0);

  return (
    <Modal
      label="Weather"
      onClose={onClose}
      className="my-auto max-h-[calc(100dvh-24px)] w-[min(480px,calc(100vw-24px))] p-5 text-start"
    >
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <h2
            ref={heading}
            tabIndex={-1}
            className="font-display text-2xl font-semibold outline-none"
          >
            {name?.name ?? "Weather"}
          </h2>
          {name?.region && <p className="text-sm text-ink-2">{name.region}</p>}
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close the weather">
          <Icon name="close" />
        </button>
      </div>

      <div role="status">
        {problem ? (
          <p className="mt-3 text-sm text-danger">{problem}</p>
        ) : (
          place && !weather && <p className="mt-3 text-sm text-ink-2">One moment…</p>
        )}
      </div>
      {!place && (
        <p className="mt-3 text-ink-2">
          Bella can show the weather where you are, or in any town you pick.
        </p>
      )}

      {weather && <Now weather={weather} />}
      {weather && air && <AirQuality air={air} />}
      {weather && <Week weather={weather} />}

      <PlacePicker
        // Empty again after every choice.
        key={choices}
        token={token}
        here={place === "here" && !problem}
        onChoose={(next) => {
          onChoose(next);
          setChoices(choices + 1);
          // The button that was pressed is gone.
          heading.current?.focus();
        }}
      />

      <p className="mt-4 text-xs text-ink-2">
        Your location is rounded to about a kilometre, then used to look up the weather
        and the name of the place. It is not stored with your account.
      </p>
      <p className="mt-2 text-xs text-ink-2">
        Weather and search by{" "}
        <a
          className={credit}
          href="https://open-meteo.com/"
          target="_blank"
          rel="noreferrer"
        >
          Open-Meteo
        </a>{" "}
        and GeoNames, air quality by Copernicus (CAMS), place names ©{" "}
        <a
          className={credit}
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          OpenStreetMap
        </a>{" "}
        contributors.
      </p>
    </Modal>
  );
}
