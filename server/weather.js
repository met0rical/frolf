// Live wind for the course. BoM publishes observation feeds; Open-Meteo is the
// fallback when the course is outside Australia or BoM cannot be reached.
// No API keys. Answers are cached so a phone on the course does not hammer either service.

import { metresBetween } from '../public/js/gps.js';
import { fromCompass } from '../public/js/wind.js';

const BOM_UA = 'frolf-weather/1.0 (disc golf scoring; observations for players on the course)';
const CACHE_MS = 10 * 60 * 1000;
const STATES = [
  ['Q', -29.2, -9, 138, 154],
  ['N', -37.6, -28, 140.9, 154],
  ['V', -39.2, -33.9, 140.9, 150.1],
  ['T', -44, -39.2, 143.5, 148.6],
  ['S', -38.1, -25.9, 129, 141.1],
  ['W', -35.2, -13.6, 112.9, 129.1],
  ['D', -26.1, -10.9, 129, 138.1],
];

const cache = new Map();

const inAustralia = (lat, lng) => lat <= -9 && lat >= -44.5 && lng >= 112 && lng <= 154.1;

function stateFor(lat, lng) {
  const hit = STATES.find(([, south, north, west, east]) => lat <= north && lat >= south && lng >= west && lng <= east);
  if (hit) return hit[0];
  if (lat > -35.2 && lat < -35 && lng > 148.7 && lng < 149.4) return 'N'; // ACT sits in the NSW feed
  return null;
}

async function get(fetchImpl, url, as = 'text') {
  const response = await fetchImpl(url, { headers: { 'User-Agent': BOM_UA, Accept: as === 'json' ? 'application/json' : '*/*' } });
  if (!response.ok) throw new Error(`Weather source answered ${response.status}`);
  return as === 'json' ? response.json() : response.text();
}

/** Nearest station with a wind reading, from BoM's published 10-minute state observations. */
export function nearestStation(xml, lat, lng) {
  const stations = [];
  for (const match of xml.matchAll(/<station\b([^>]*)>([\s\S]*?)<\/station>/g)) {
    const attrs = Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const body = match[2];
    const value = (type) => {
      const found = body.match(new RegExp(`<element[^>]*type="${type}"[^>]*>([^<]*)</element>`));
      return found ? found[1] : null;
    };
    const speed = Number(value('wind_spd_kmh'));
    const fromDeg = value('wind_dir_deg');
    const dir = value('wind_dir');
    if (!attrs.lat || !attrs.lon || !Number.isFinite(speed)) continue;
    stations.push({
      wmo: attrs['wmo-id'],
      name: attrs.description || attrs['stn-name'],
      lat: Number(attrs.lat),
      lng: Number(attrs.lon),
      speedKmh: speed,
      gustKmh: value('gust_kmh') == null || value('gust_kmh') === '' ? null : Number(value('gust_kmh')),
      fromDeg: fromDeg != null && fromDeg !== '' ? Number(fromDeg) : fromCompass(dir),
      from: dir,
      at: (body.match(/time-local="([^"]+)"/) || [])[1] ?? null,
    });
  }
  if (!stations.length) return null;
  const here = { lat, lng };
  return stations.reduce((best, station) =>
    metresBetween(here, station) < metresBetween(here, best) ? station : best);
}

function fromBomJson(data, station) {
  const latest = data?.observations?.data?.[0];
  if (!latest) return null;
  const speed = Number(latest.wind_spd_kmh);
  if (!Number.isFinite(speed)) return null;
  const gust = latest.gust_kmh === '-' || latest.gust_kmh == null ? null : Number(latest.gust_kmh);
  return {
    source: 'bom',
    sourceName: 'Bureau of Meteorology',
    station: latest.name || station.name,
    stationId: String(latest.wmo || station.wmo),
    speedKmh: speed,
    gustKmh: Number.isFinite(gust) ? gust : station.gustKmh,
    from: latest.wind_dir && latest.wind_dir !== '-' ? latest.wind_dir : station.from,
    fromDeg: fromCompass(latest.wind_dir) ?? station.fromDeg,
    at: latest.local_date_time_full || station.at,
    attribution: '© Bureau of Meteorology',
  };
}

async function fromBom(fetchImpl, lat, lng) {
  const state = stateFor(lat, lng);
  if (!state) return null;
  const xml = await get(fetchImpl, `https://www.bom.gov.au/fwo/ID${state}60920.xml`);
  const station = nearestStation(xml, lat, lng);
  if (!station) return null;
  try {
    const json = await get(fetchImpl, `https://www.bom.gov.au/fwo/ID${state}60801/ID${state}60801.${station.wmo}.json`, 'json');
    const reading = fromBomJson(json, station);
    if (reading) return reading;
  } catch {
    // The JSON station feed is preferred; the XML product already has the same wind.
  }
  return {
    source: 'bom',
    sourceName: 'Bureau of Meteorology',
    station: station.name,
    stationId: String(station.wmo),
    speedKmh: station.speedKmh,
    gustKmh: Number.isFinite(station.gustKmh) ? station.gustKmh : null,
    from: station.from,
    fromDeg: station.fromDeg,
    at: station.at,
    attribution: '© Bureau of Meteorology',
  };
}

async function fromOpenMeteo(fetchImpl, lat, lng) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kmh`;
  const data = await get(fetchImpl, url, 'json');
  if (data?.error || !data?.current) throw new Error(data?.reason || 'Open-Meteo did not return wind.');
  return {
    source: 'open-meteo',
    sourceName: 'Open-Meteo',
    station: null,
    stationId: null,
    speedKmh: data.current.wind_speed_10m,
    gustKmh: data.current.wind_gusts_10m ?? null,
    from: null,
    fromDeg: data.current.wind_direction_10m,
    at: data.current.time,
    attribution: 'Weather data by Open-Meteo.com',
  };
}

export async function geocode(fetchImpl, place) {
  if (!place) return null;
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1`;
  const data = await get(fetchImpl, url, 'json');
  const hit = data?.results?.[0];
  return hit ? { lat: hit.latitude, lng: hit.longitude, name: hit.name } : null;
}

/** Average of marked baskets, then any GPS throw, then the tournament place name. */
export async function courseLocation({ holes, shots, place }, fetchImpl) {
  const pins = holes.map((h) => h.pin).filter(Boolean);
  if (pins.length) {
    return {
      lat: pins.reduce((n, p) => n + p.lat, 0) / pins.length,
      lng: pins.reduce((n, p) => n + p.lng, 0) / pins.length,
      how: 'baskets',
    };
  }
  const spot = shots.flatMap((s) => s.spots ?? [])[0];
  if (spot) return { lat: spot.lat, lng: spot.lng, how: 'throws' };
  const found = await geocode(fetchImpl, place);
  return found ? { ...found, how: 'place' } : null;
}

export async function lookupWind(location, fetchImpl = fetch) {
  if (!location) return { error: 'Mark a basket by GPS, or set a place name in Settings, so wind can be looked up.' };
  const key = `${location.lat.toFixed(3)},${location.lng.toFixed(3)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return { ...hit.value, location };
  let value;
  try {
    if (inAustralia(location.lat, location.lng)) value = await fromBom(fetchImpl, location.lat, location.lng);
  } catch {
    value = null;
  }
  if (!value) {
    try {
      value = await fromOpenMeteo(fetchImpl, location.lat, location.lng);
      value.fallback = true;
    } catch (error) {
      value = { error: error.message || 'Wind is not available right now.' };
    }
  }
  cache.set(key, { at: Date.now(), value });
  return { ...value, location };
}

export function clearWeatherCache() {
  cache.clear();
}
