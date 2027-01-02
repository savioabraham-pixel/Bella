import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  airOf,
  clockOf,
  dayOf,
  degrees,
  forgetPlace,
  keepPlace,
  quarterOf,
  readPlace,
  skyOf,
  whereAmI,
} from "@/lib/weather";

const AMSTERDAM = {
  name: "Amsterdam",
  region: "North Holland, Netherlands",
  latitude: 52.37,
  longitude: 4.89,
};

describe("the sky", () => {
  // Every code in Open-Meteo's documentation.
  it.each([
    0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81,
    82, 85, 86, 95, 96, 97, 99,
  ])("has words for code %i", (code) => {
    expect(skyOf(code).words).not.toBe("");
  });

  it.each([null, 42])("says nothing about code %s", (code) => {
    expect(skyOf(code)).toEqual({ words: "", icon: "overcast" });
  });
});

it.each([
  [24.2, "24°"],
  [-0.4, "0°"],
  [-3.6, "-4°"],
  [null, "–"],
])("writes %s as %s", (celsius, text) => {
  expect(degrees(celsius)).toBe(text);
});

describe("the air", () => {
  it.each([
    [9.9, 19.9, "good"],
    [10, 0, "fair"],
    [0, 20, "fair"],
    [25, 0, "moderate"],
    [0, 100, "poor"],
    [74.9, 199.9, "poor"],
    [75, 0, "very poor"],
    // Dust from the desert: the worse of the two decides.
    [5, 250, "very poor"],
  ])("with %i and %i is %s", (pm2_5, pm10, words) => {
    expect(airOf({ pm2_5, pm10 }).words).toBe(words);
  });

  it.each([
    [15, 45, "within the WHO guideline"],
    [16, 0, "a little over the WHO guideline"],
    [0, 90, "2 times the WHO guideline"],
    [101, 103, "7 times the WHO guideline"],
  ])("with %i and %i is %s", (pm2_5, pm10, limit) => {
    expect(airOf({ pm2_5, pm10 }).limit).toBe(limit);
  });
});

describe("times of the place", () => {
  afterEach(() => vi.unstubAllEnvs());

  // The second one skips from 02:00 to 03:00 in the night of 29 March 2026.
  it.each(["Asia/Kolkata", "Europe/Amsterdam", "America/Los_Angeles"])(
    "do not move with this device, in %s",
    (zone) => {
      vi.stubEnv("TZ", zone);
      expect(clockOf("2026-03-29T02:30")).toMatch(/^0?2:30/);
      expect(dayOf("2026-03-29")).toBe("Sunday");
    },
  );
});

it("looks again every quarter of an hour", () => {
  const at = (time: string) => quarterOf(new Date(`2027-01-02T${time}Z`));
  expect(at("10:14:59")).toBe(at("10:00:00"));
  expect(at("10:15:00")).toBe(at("10:00:00") + 1);
});

describe("the place", () => {
  let storage: Map<string, string>;
  beforeEach(() => {
    storage = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is unknown until somebody says it", () => {
    expect(readPlace()).toBeNull();
  });

  it("is kept until it is forgotten", () => {
    keepPlace(AMSTERDAM);
    expect(readPlace()).toEqual(AMSTERDAM);

    keepPlace("here");
    expect(readPlace()).toBe("here");

    forgetPlace();
    expect(readPlace()).toBeNull();
  });

  it("is dropped when it cannot be read", () => {
    storage.set("bella.place", "{");
    expect(readPlace()).toBeNull();
    expect(storage.size).toBe(0);
  });
});

describe("where this device is", () => {
  afterEach(() => vi.unstubAllGlobals());

  const device = (getCurrentPosition?: Geolocation["getCurrentPosition"]) =>
    vi.stubGlobal("navigator", {
      geolocation: getCurrentPosition && { getCurrentPosition },
    });

  it("is rounded before anybody else sees it", async () => {
    device((found) =>
      found({
        coords: { latitude: 52.372134, longitude: -4.896782 },
      } as GeolocationPosition),
    );
    expect(await whereAmI()).toEqual({ latitude: 52.37, longitude: -4.9 });
  });

  it.each([
    [1, "does not let Bella see where you are"],
    [2, "could not tell where it is"],
    [3, "could not tell where it is"],
  ])("fails with words for the person, for error %i", async (code, words) => {
    device((_, failed) => failed?.({ code } as GeolocationPositionError));
    await expect(whereAmI()).rejects.toThrow(words);
  });

  it("fails the same way on a page without HTTPS", async () => {
    device();
    await expect(whereAmI()).rejects.toThrow("could not tell where it is");
  });
});
