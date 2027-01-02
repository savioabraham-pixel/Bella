import Image, { type StaticImageData } from "next/image";

import { skyOf } from "@/lib/weather";
import clearDay from "@/components/weather-icons/clear-day.svg";
import clearNight from "@/components/weather-icons/clear-night.svg";
import mist from "@/components/weather-icons/mist.svg";
import overcast from "@/components/weather-icons/overcast.svg";
import partlyCloudyDay from "@/components/weather-icons/partly-cloudy-day.svg";
import partlyCloudyNight from "@/components/weather-icons/partly-cloudy-night.svg";
import rain from "@/components/weather-icons/rain.svg";
import showersDay from "@/components/weather-icons/partly-cloudy-day-rain.svg";
import showersNight from "@/components/weather-icons/partly-cloudy-night-rain.svg";
import snow from "@/components/weather-icons/snow.svg";
import thunder from "@/components/weather-icons/thunderstorms-rain.svg";

/** Meteocons by Bas Milius, in the colours the old app gave them and holding still. */
const PICTURES: Record<string, { day: StaticImageData; night: StaticImageData }> = {
  clear: { day: clearDay, night: clearNight },
  "partly-cloudy": { day: partlyCloudyDay, night: partlyCloudyNight },
  overcast: { day: overcast, night: overcast },
  mist: { day: mist, night: mist },
  rain: { day: rain, night: rain },
  showers: { day: showersDay, night: showersNight },
  snow: { day: snow, night: snow },
  thunder: { day: thunder, night: thunder },
};

/** Decorative: the words are always next to it. */
export function Sky({
  code,
  isDay = true,
  size,
}: {
  code: number | null;
  isDay?: boolean;
  size: number;
}) {
  const picture = PICTURES[skyOf(code).icon]?.[isDay ? "day" : "night"] ?? overcast;
  return <Image src={picture} alt="" width={size} height={size} className="shrink-0" />;
}
