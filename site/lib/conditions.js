// Wind, gusts, temperature and rain from Open-Meteo; high and low tides from NOAA.
// Both services allow direct calls from a browser, so the app fetches them itself on every open.

import { addDays } from './time.js';
import { STRIP_START, STRIP_COLS, stripCol } from './plan.js';

// Mid-bay between Bay Shore and Fair Harbor. This lands on an over-water HRRR cell (elevation 0);
// a point nearer Bay Shore can snap to a different cell and read 2-4 knots lower.
export const POINT = { lat: 40.66, lon: -73.20 };
export const TIDE_STATION = '8515102';   // Bayshore, Long Island

// "Rain likely": probability of at least 50%, or the 3 km model itself puts real rain in that hour.
export const RAIN_PROB = 50, RAIN_MM = 0.5;

// best_match is HRRR (3 km) here, and falls back to coarser models by itself past HRRR's range.
export const weatherUrl = () => 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
  latitude: POINT.lat, longitude: POINT.lon, timezone: 'America/New_York', forecast_days: 3,
  wind_speed_unit: 'kn', temperature_unit: 'fahrenheit',
  minutely_15: 'wind_speed_10m,wind_gusts_10m',
  hourly: 'temperature_2m,precipitation_probability,precipitation,wind_direction_10m',
});

export const tideUrl = (today) => 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?' + new URLSearchParams({
  product: 'predictions', station: TIDE_STATION, datum: 'MLLW', interval: 'hilo', units: 'english',
  time_zone: 'lst_ldt', format: 'json', begin_date: today.replaceAll('-', ''), end_date: addDays(today, 2).replaceAll('-', ''),
});

export function checkWeather(j) {
  if (!j?.minutely_15?.time?.length || !j?.hourly?.time?.length) throw new Error(j?.reason || 'Unexpected weather response');
  if (j.minutely_15_units?.wind_speed_10m !== 'kn') throw new Error('Wind is not in knots');
  return j;
}

export function checkTides(j) {
  if (!Array.isArray(j?.predictions)) throw new Error(j?.error?.message || 'Unexpected tide response');
  return j;
}

/** The strip for one date, or null if the forecast does not cover it. */
export function windDay(wx, d) {
  if (!wx) return null;
  const q = wx.minutely_15, h = wx.hourly;
  const at = (hour, min = 0) => `${d}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  const wind = [], gust = [];
  for (let i = 0; i <= (STRIP_COLS - 1) * 4; i++) {
    const k = q.time.indexOf(at(STRIP_START + Math.floor(i / 4), (i % 4) * 15));
    const w = q.wind_speed_10m[k], g = q.wind_gusts_10m[k];
    if (k < 0 || w == null) return null;
    wind.push(w);
    gust.push(Math.max(w, g ?? w));   // a gust is never below the steady wind
  }
  const cols = [];
  for (let c = 0; c < STRIP_COLS; c++) {
    const k = h.time.indexOf(at(STRIP_START + c));
    // Hourly rain is stamped at the END of its hour: the 8a column (8:00-8:59) is the 9:00 value.
    const p = h.precipitation_probability[k + 1], mm = h.precipitation[k + 1];
    cols.push({ temp: h.temperature_2m[k], from: h.wind_direction_10m[k], rain: (p ?? 0) >= RAIN_PROB || (mm ?? 0) >= RAIN_MM });
  }
  return { wind, gust, cols };
}

/** Map of strip column -> 'H' | 'L' for one date. */
export function tideCols(tides, d) {
  const out = {};
  for (const { t, type } of tides?.predictions ?? []) {
    if (!t.startsWith(d)) continue;
    const c = stripCol(Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16)));
    if (c >= 0) out[c] = type;
  }
  return out;
}
