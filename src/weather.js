// Météo via Open-Meteo (données publiques, sans clé). Cache mémoire + base en cas de panne.
import { WEATHER_CITIES } from './config.js';
import { kv } from './db.js';
import { fetchWithTimeout, log } from './util.js';

export const WMO = {
  0: ['Ciel dégagé', 'sun'], 1: ['Plutôt ensoleillé', 'sun'], 2: ['Partiellement nuageux', 'partly'], 3: ['Couvert', 'cloud'],
  45: ['Brouillard', 'fog'], 48: ['Brouillard givrant', 'fog'],
  51: ['Bruine légère', 'drizzle'], 53: ['Bruine', 'drizzle'], 55: ['Bruine dense', 'drizzle'],
  56: ['Bruine verglaçante', 'drizzle'], 57: ['Bruine verglaçante', 'drizzle'],
  61: ['Pluie faible', 'rain'], 63: ['Pluie', 'rain'], 65: ['Forte pluie', 'rain'],
  66: ['Pluie verglaçante', 'rain'], 67: ['Pluie verglaçante forte', 'rain'],
  71: ['Neige faible', 'snow'], 73: ['Neige', 'snow'], 75: ['Fortes chutes de neige', 'snow'], 77: ['Grains de neige', 'snow'],
  80: ['Averses', 'showers'], 81: ['Averses modérées', 'showers'], 82: ['Violentes averses', 'showers'],
  85: ['Averses de neige', 'snow'], 86: ['Fortes averses de neige', 'snow'],
  95: ['Orages', 'storm'], 96: ['Orages avec grêle', 'storm'], 99: ['Orages violents avec grêle', 'storm'],
};

const DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,uv_index_max,sunrise,sunset';
const CURRENT = 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_gusts_10m,is_day';

/** Indicateurs de risque calculés à partir des prévisions (pas une vigilance officielle). */
function risks(d) {
  const out = [];
  if (d.gust >= 100) out.push({ level: 3, type: 'vent', label: `Rafales jusqu'à ${d.gust} km/h` });
  else if (d.gust >= 75) out.push({ level: 2, type: 'vent', label: `Vent fort, rafales à ${d.gust} km/h` });
  if (d.precip >= 30) out.push({ level: 3, type: 'pluie', label: `Fortes pluies (${d.precip} mm)` });
  else if (d.precip >= 15) out.push({ level: 2, type: 'pluie', label: `Pluies soutenues (${d.precip} mm)` });
  if ([95, 96, 99].includes(d.code)) out.push({ level: d.code === 95 ? 2 : 3, type: 'orage', label: WMO[d.code][0] });
  if ([71, 73, 75, 77, 85, 86].includes(d.code)) out.push({ level: d.code >= 75 ? 3 : 2, type: 'neige', label: WMO[d.code][0] });
  if ([56, 57, 66, 67, 48].includes(d.code)) out.push({ level: 2, type: 'verglas', label: 'Risque de verglas' });
  if (d.max >= 35) out.push({ level: 3, type: 'chaleur', label: `Forte chaleur (${d.max} °C)` });
  else if (d.max >= 31) out.push({ level: 2, type: 'chaleur', label: `Chaleur (${d.max} °C)` });
  if (d.min <= -7) out.push({ level: 3, type: 'froid', label: `Grand froid (${d.min} °C)` });
  else if (d.min <= -3) out.push({ level: 2, type: 'froid', label: `Gelées marquées (${d.min} °C)` });
  return out;
}

function shape(city, w) {
  const days = w.daily.time.map((date, i) => {
    const d = {
      date,
      code: w.daily.weather_code[i],
      max: Math.round(w.daily.temperature_2m_max[i]),
      min: Math.round(w.daily.temperature_2m_min[i]),
      precip: Math.round((w.daily.precipitation_sum[i] || 0) * 10) / 10,
      rainProb: w.daily.precipitation_probability_max?.[i] ?? null,
      gust: Math.round(w.daily.wind_gusts_10m_max[i] || 0),
      uv: w.daily.uv_index_max?.[i] ?? null,
      sunrise: w.daily.sunrise[i],
      sunset: w.daily.sunset[i],
    };
    d.label = WMO[d.code]?.[0] || '—';
    d.icon = WMO[d.code]?.[1] || 'cloud';
    d.risks = risks(d);
    return d;
  });
  const c = w.current;
  return {
    ...city,
    current: c ? {
      temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature), humidity: c.relative_humidity_2m,
      wind: Math.round(c.wind_speed_10m), gust: Math.round(c.wind_gusts_10m), code: c.weather_code,
      label: WMO[c.weather_code]?.[0] || '—', icon: WMO[c.weather_code]?.[1] || 'cloud', isDay: Boolean(c.is_day), time: c.time,
    } : null,
    days,
  };
}

async function fetchMany(cities, days = 7) {
  const lat = cities.map((c) => c.lat).join(',');
  const lon = cities.map((c) => c.lon).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${CURRENT}&daily=${DAILY}&timezone=auto&forecast_days=${days}&wind_speed_unit=kmh`;
  const res = await fetchWithTimeout(url, { timeout: 15000 });
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const json = await res.json();
  const arr = Array.isArray(json) ? json : [json];
  return cities.map((c, i) => shape(c, arr[i]));
}

let memo = null;
const TTL = 30 * 60e3;

export async function getWeather({ force = false } = {}) {
  if (!force && memo && Date.now() - memo.at < TTL) return memo.data;
  try {
    const [france, world] = await Promise.all([fetchMany(WEATHER_CITIES.france), fetchMany(WEATHER_CITIES.world, 5)]);
    const data = { updatedAt: new Date().toISOString(), france, world, provider: 'Open-Meteo' };
    memo = { at: Date.now(), data };
    kv.set('weather', data);
    return data;
  } catch (e) {
    log('Météo indisponible, utilisation du cache :', e.message);
    const cached = kv.get('weather');
    if (cached) return { ...cached.value, stale: true };
    throw e;
  }
}

const localMemo = new Map();
export async function getLocalWeather(lat, lon) {
  const key = `${lat.toFixed(1)},${lon.toFixed(1)}`;
  const hit = localMemo.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const [w] = await fetchMany([{ id: 'local', name: 'Votre position', lat: Number(lat.toFixed(2)), lon: Number(lon.toFixed(2)) }], 3);
  localMemo.set(key, { at: Date.now(), data: w });
  if (localMemo.size > 500) localMemo.delete(localMemo.keys().next().value);
  return w;
}
