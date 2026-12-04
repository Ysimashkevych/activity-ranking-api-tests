// WMO weather interpretation codes as used by Open-Meteo's `weather_code`.
// https://open-meteo.com/en/docs#weather_variable_documentation
const WMO_CODES: Record<string, number> = {
  'clear sky': 0,
  'mainly clear': 1,
  'partly cloudy': 2,
  overcast: 3,
  fog: 45,
  drizzle: 53,
  'light rain': 61,
  rain: 63,
  'heavy rain': 65,
  'light snow': 71,
  snow: 73,
  'heavy snow': 75,
  'snow showers': 86,
  thunderstorm: 95,
};

export interface DayWeather {
  weatherCode: number;
  maxTemp: number;
  minTemp: number;
  precipitation: number; // mm
  snowfall: number | null; // cm
  wind: number; // km/h, daily max at 10m
  gusts: number; // km/h
}

export const MILD_DRY_DAY: DayWeather = {
  weatherCode: WMO_CODES['partly cloudy']!,
  maxTemp: 15,
  minTemp: 8,
  precipitation: 0,
  snowfall: 0,
  wind: 12,
  gusts: 22,
};

export function weatherCodeFor(description: string): number {
  const code = WMO_CODES[description.trim().toLowerCase()];
  if (code === undefined) {
    throw new Error(`Unknown weather "${description}". Known: ${Object.keys(WMO_CODES).join(', ')}`);
  }
  return code;
}

/** Turns a Gherkin forecast row into a DayWeather. */
export function dayFromRow(row: Record<string, string>): DayWeather {
  const num = (key: string) => {
    const value = Number(row[key]);
    if (row[key] === undefined || Number.isNaN(value))
      throw new Error(`Column "${key}" missing or not a number`);
    return value;
  };
  return {
    weatherCode: weatherCodeFor(row.weather ?? ''),
    maxTemp: num('max temp'),
    minTemp: num('min temp'),
    precipitation: num('precipitation'),
    snowfall: num('snowfall'),
    wind: num('wind'),
    gusts: num('gusts'),
  };
}
