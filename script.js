/* ClimaTrack — vanilla JS. Open-Meteo (geocoding + forecast) and optional OpenWeather (current conditions). */
window.CLIMATRACK_CONFIG_READY.then(config => {
'use strict';
const KEY = config.OPENWEATHER_API_KEY || '';
const hasKey = !!KEY && !KEY.startsWith('PASTE');
const GEO = config.OPENMETEO_GEOCODING_URL;
const FC = config.OPENMETEO_FORECAST_URL;
const OW = config.OPENWEATHER_CURRENT_URL;
const OWR = config.OPENWEATHER_REVERSE_URL;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

// ---------- storage (localStorage, never the API key) ----------
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('ct_' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('ct_' + k, JSON.stringify(v)); } catch (e) { console.warn(e); } },
  del: k => { try { localStorage.removeItem('ct_' + k); } catch { /* ignore */ } }
};
const S = { unit: store.get('unit', 'c'), theme: store.get('theme', 'dark'), favs: store.get('favs', []),
  recent: store.get('recent', []), def: store.get('def', null), place: null, w: null };
const LONDON = { name: 'London', admin: 'England', country: 'United Kingdom', cc: 'GB', lat: 51.5072, lon: -0.1276 };

// ---------- helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icons = () => window.lucide && window.lucide.createIcons();
const num = v => v != null && !isNaN(v);
const fmt = (v, s = '') => num(v) ? Math.round(v) + s : 'N/A';
const T = c => num(c) ? Math.round(S.unit === 'f' ? c * 9 / 5 + 32 : c) + '°' : 'N/A';
const pkey = p => p.lat.toFixed(2) + ',' + p.lon.toFixed(2);
const place = p => [p.name, p.admin, p.country].filter(Boolean).join(', ');
const slim = p => ({ name: p.name, admin: p.admin, country: p.country, cc: p.cc, lat: p.lat, lon: p.lon });
const dir = d => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8];
const uvLevel = u => u < 3 ? 'Low' : u < 6 ? 'Moderate' : u < 8 ? 'High' : u < 11 ? 'Very High' : 'Extreme';
const regionName = cc => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) || cc; } catch { return cc || ''; } };
// WMO weather code -> [label, lucide icon, visual style]
const WX = c => c === 0 ? ['Clear sky', 'sun', 'clear'] : c <= 2 ? ['Partly cloudy', 'cloud-sun', 'cloudy'] : c === 3 ? ['Overcast', 'cloud', 'cloudy']
  : c <= 48 ? ['Fog', 'cloud-fog', 'fog'] : c <= 57 ? ['Drizzle', 'cloud-drizzle', 'rain'] : c <= 67 ? ['Rain', 'cloud-rain', 'rain']
  : c <= 77 ? ['Snow', 'snowflake', 'snow'] : c <= 82 ? ['Rain showers', 'cloud-rain', 'rain'] : c <= 86 ? ['Snow showers', 'cloud-snow', 'snow']
  : ['Thunderstorm', 'cloud-lightning', 'storm'];
const msg = $('#msg');
const showMsg = (t, type = 'error') => { msg.textContent = t; msg.className = 'msg ' + type; msg.hidden = false; };
const hideMsg = () => { msg.hidden = true; };

// ---------- network ----------
async function getJSON(url) {
  let r;
  try { r = await fetch(url); } catch (e) {
    console.error('Network error', e);
    throw new Error(navigator.onLine ? 'Could not reach the weather service. Please try again.' : 'No internet connection. Check your network and try again.');
  }
  if (!r.ok) {
    console.error('HTTP', r.status, url.split('?')[0]); // query string omitted: it may hold the API key
    const e = new Error(r.status === 429 ? 'Too many requests right now. Please wait a minute and try again.' : 'The weather service is unavailable. Please try again later.');
    e.status = r.status; throw e;
  }
  return r.json();
}
const toPlace = r => ({ name: r.name, admin: r.admin1 || '', country: r.country || '', cc: r.country_code || '', lat: r.latitude, lon: r.longitude });
const geocode = async (name, n) => ((await getJSON(`${GEO}?name=${encodeURIComponent(name)}&count=${n}&language=en&format=json`)).results || []).map(toPlace);

const cache = new Map(); // 10-minute cache per location
async function fetchWeather(p) {
  const k = pkey(p), hit = cache.get(k);
  if (hit && Date.now() - hit.t < 6e5) return hit.w;
  const om = await getJSON(`${FC}?latitude=${p.lat}&longitude=${p.lon}&timezone=auto&forecast_days=7&wind_speed_unit=kmh` +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,pressure_msl,cloud_cover,wind_speed_10m,wind_direction_10m,weather_code' +
    '&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m,visibility,uv_index' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset');
  const { current: c, hourly: h, daily: d } = om;
  if (!c || !h || !d) throw new Error('Weather data is missing for this location. Please try another city.');
  const i = Math.max(0, h.time.indexOf(c.time.slice(0, 13) + ':00')); // current hour in the city's own timezone
  const w = {
    tz: om.timezone, now: c.time, rise: d.sunrise[0], set: d.sunset[0],
    cur: { t: c.temperature_2m, fl: c.apparent_temperature, hum: c.relative_humidity_2m, p: c.pressure_msl, cl: c.cloud_cover,
      ws: c.wind_speed_10m, wd: c.wind_direction_10m, code: c.weather_code, vis: h.visibility[i] == null ? null : h.visibility[i] / 1000,
      uv: h.uv_index[i], pop: h.precipitation_probability[i], src: 'Open-Meteo' },
    hours: h.time.slice(i, i + 24).map((t, j) => ({ t, temp: h.temperature_2m[i + j], pop: h.precipitation_probability[i + j], code: h.weather_code[i + j], ws: h.wind_speed_10m[i + j] })),
    days: d.time.slice(0, 7).map((t, j) => ({ t, code: d.weather_code[j], hi: d.temperature_2m_max[j], lo: d.temperature_2m_min[j], pop: d.precipitation_probability_max[j], uv: d.uv_index_max[j] }))
  };
  if (hasKey) { // OpenWeather overrides current conditions; Open-Meteo data is the fallback
    try {
      const o = await getJSON(`${OW}?lat=${p.lat}&lon=${p.lon}&units=metric&appid=${encodeURIComponent(KEY)}`);
      Object.assign(w.cur, { t: o.main.temp, fl: o.main.feels_like, hum: o.main.humidity, p: o.main.pressure, cl: o.clouds ? o.clouds.all : w.cur.cl,
        ws: o.wind.speed * 3.6, wd: num(o.wind.deg) ? o.wind.deg : w.cur.wd, vis: num(o.visibility) ? o.visibility / 1000 : w.cur.vis, src: 'OpenWeather' });
    } catch (e) {
      console.error('OpenWeather failed', e);
      if (e.status === 401) w.keyIssue = 'OpenWeather rejected your API key (it may be wrong, or a new key is not activated yet — this can take a few hours). Showing Open-Meteo data instead.';
    }
  }
  cache.set(k, { t: Date.now(), w });
  return w;
}

// ---------- load a place ----------
let lTok = 0;
async function load(p, track = true) {
  closeSugg(); q.value = ''; hideMsg();
  const t = ++lTok; document.body.classList.add('loading');
  try {
    const w = await fetchWeather(p);
    if (t !== lTok) return; // a newer request took over: never mix cities
    S.place = p; S.w = w;
    if (track) addRecent(p);
    render();
    if (w.keyIssue) showMsg(w.keyIssue, 'info');
  } catch (e) { if (t === lTok) showMsg(e.message); }
  finally { if (t === lTok) document.body.classList.remove('loading'); }
}

// ---------- search + autocomplete ----------
const q = $('#q'), sugg = $('#sugg');
let items = [], active = -1, sTok = 0, timer;
function closeSugg() { sTok++; sugg.hidden = true; items = []; active = -1; q.setAttribute('aria-expanded', 'false'); }
function renderSugg() {
  sugg.innerHTML = items.length ? items.map((p, i) => `<li role="option" id="s${i}" data-i="${i}"><i data-lucide="map-pin"></i><span><b>${esc(p.name)}</b><br><small>${esc([p.admin, p.country].filter(Boolean).join(', '))}</small></span></li>`).join('')
    : '<li class="none">No cities found. Try another spelling.</li>';
  sugg.hidden = false; q.setAttribute('aria-expanded', 'true'); icons();
}
function setActive(i) {
  active = i;
  $$('#sugg li').forEach((li, j) => { li.classList.toggle('on', j === i); li.setAttribute('aria-selected', j === i); });
  if (i >= 0) { $('#s' + i).scrollIntoView({ block: 'nearest' }); q.setAttribute('aria-activedescendant', 's' + i); }
}
async function suggest(v) {
  const t = ++sTok;
  try { const r = await geocode(v, 7); if (t !== sTok) return; items = r; active = -1; renderSugg(); }
  catch (e) { closeSugg(); showMsg(e.message); }
}
async function searchTyped(v) {
  if (!v) return showMsg('Please type a city name to search.');
  try {
    const r = (await geocode(v, 1))[0];
    if (!r) return showMsg(`No city found for "${v}". Check the spelling or pick a suggestion.`);
    load(r);
  } catch (e) { showMsg(e.message); }
}
q.addEventListener('input', () => {
  clearTimeout(timer); const v = q.value.trim();
  if (v.length < 2) return closeSugg();
  timer = setTimeout(() => suggest(v), 300); // debounce
});
q.addEventListener('keydown', e => {
  const open = !sugg.hidden && items.length > 0;
  if (e.key === 'ArrowDown' && open) { e.preventDefault(); setActive((active + 1) % items.length); }
  else if (e.key === 'ArrowUp' && open) { e.preventDefault(); setActive((active - 1 + items.length) % items.length); }
  else if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); open && active >= 0 ? load(items[active]) : searchTyped(q.value.trim()); }
  else if (e.key === 'Escape') closeSugg();
});
sugg.addEventListener('mousedown', e => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); load(items[+li.dataset.i]); } });

// ---------- geolocation (only on button click) ----------
function detect() {
  if (!navigator.geolocation) return showMsg('Your browser does not support location detection. Please search for a city instead.');
  showMsg('Waiting for location permission…', 'info');
  navigator.geolocation.getCurrentPosition(async pos => {
    const { latitude: lat, longitude: lon } = pos.coords;
    let p = { name: 'Your location', admin: '', country: '', cc: '', lat, lon };
    if (hasKey) { // Open-Meteo has no reverse geocoding, so OpenWeather names the spot
      try {
        const r = (await getJSON(`${OWR}?lat=${lat}&lon=${lon}&limit=1&appid=${encodeURIComponent(KEY)}`))[0];
        if (r) p = { name: r.name, admin: r.state || '', cc: r.country || '', country: regionName(r.country), lat, lon };
      } catch (e) { console.warn('Reverse geocoding failed', e); }
    }
    load(p);
  }, err => showMsg({ 1: 'Location permission was denied. You can still search for any city.', 2: 'Your location is unavailable right now. Please search for a city instead.', 3: 'The location request timed out. Try again or search for a city.' }[err.code] || 'Could not detect your location.'),
  { timeout: 10000, maximumAge: 300000 });
}

// ---------- rendering ----------
const ltime = tz => new Date().toLocaleString('en', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
const hrs = t => new Date(t).toLocaleTimeString('en', { hour: 'numeric' });
const clock = t => new Date(t).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
const isFav = p => S.favs.some(f => pkey(f) === pkey(p));

function renderHero() {
  const { cur: c, days } = S.w, p = S.place, [label, ic, kind] = WX(c.code), d = days[0];
  $('#hero').className = 'hero card fx-' + kind;
  $('#hero').innerHTML = `<div><p class="loc"><i data-lucide="map-pin"></i>${esc(place(p))}${p.cc ? ' (' + esc(p.cc) + ')' : ''}</p>
    <p class="muted">${esc(ltime(S.w.tz))}</p><div class="temp">${T(c.t)}</div><p class="cond">${label}</p>
    <p class="muted">Feels like ${T(c.fl)} · High ${T(d.hi)} · Low ${T(d.lo)} · Rain ${fmt(c.pop, '%')}</p>
    <button class="btn" id="favBtn"><i data-lucide="heart"></i>${isFav(p) ? 'Remove from favourites' : 'Add to favourites'}</button>
    <p><small>Current data: ${c.src}</small></p></div><i data-lucide="${ic}" class="big"></i>`;
}
function renderAlerts() { // calculated indicators only, never official warnings
  const c = S.w.cur, d = S.w.days[0], a = [];
  if (c.code >= 95 || d.code >= 95) a.push('Thunderstorms are possible today.');
  if ((d.pop ?? 0) >= 70) a.push(`High chance of rain today (${d.pop}%).`);
  if ((d.uv ?? 0) >= 8) a.push(`UV index may reach ${Math.round(d.uv)} (${uvLevel(d.uv)}). Use sun protection.`);
  if ((c.ws ?? 0) >= 40) a.push(`Strong wind right now (${Math.round(c.ws)} km/h).`);
  if ((d.hi ?? 0) >= 40) a.push('Very high temperatures expected today.');
  if ((d.lo ?? 0) <= -10) a.push('Very low temperatures expected today.');
  $('#alerts').innerHTML = a.length ? `<div class="card alert"><b><i data-lucide="triangle-alert"></i>Weather indicators</b><ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul><small>Calculated from forecast data. These are not official government warnings.</small></div>` : '';
}
function renderHL() {
  const c = S.w.cur;
  $('#hl').innerHTML = [
    ['droplets', 'Humidity', fmt(c.hum, '%'), 'Moisture in the air', c.hum],
    ['wind', 'Wind speed', fmt(c.ws, ' km/h'), 'Measured 10 m above ground'],
    ['compass', 'Wind direction', num(c.wd) ? dir(c.wd) + ' · ' + Math.round(c.wd) + '°' : 'N/A', 'Direction the wind blows from'],
    ['sun', 'UV index', fmt(c.uv), num(c.uv) ? uvLevel(c.uv) + ' risk' : 'No data'],
    ['eye', 'Visibility', num(c.vis) ? c.vis.toFixed(1) + ' km' : 'N/A', 'How far you can see'],
    ['gauge', 'Pressure', fmt(c.p, ' hPa'), 'Sea-level pressure'],
    ['cloud', 'Cloud cover', fmt(c.cl, '%'), 'Share of sky covered', c.cl],
    ['thermometer', 'Feels like', T(c.fl), 'Apparent temperature'],
    ['umbrella', 'Rain probability', fmt(c.pop, '%'), 'Chance of rain this hour', c.pop]
  ].map(([i, l, v, n, b]) => `<div class="card hl"><i data-lucide="${i}"></i><span class="muted">${l}</span><strong>${v}</strong><small>${n}</small>${num(b) ? `<div class="bar"><i style="width:${Math.min(100, b)}%"></i></div>` : ''}</div>`).join('');
}
function renderHourly() {
  $('#hourly').innerHTML = S.w.hours.map((h, i) => `<div class="card hr${i ? '' : ' now'}"><span>${i ? hrs(h.t) : 'Now'}</span><i data-lucide="${WX(h.code)[1]}"></i><b>${T(h.temp)}</b><small><i data-lucide="droplets"></i>${fmt(h.pop, '%')}</small><small><i data-lucide="wind"></i>${fmt(h.ws)} km/h</small></div>`).join('');
}
function renderDaily() {
  const ds = S.w.days, min = Math.min(...ds.map(d => d.lo)), max = Math.max(...ds.map(d => d.hi)), span = (max - min) || 1;
  $('#daily').innerHTML = ds.map((d, j) => {
    const dt = new Date(d.t + 'T12:00:00'), [label, ic] = WX(d.code);
    return `<div class="card day${j ? '' : ' today'}"><div><b>${j ? dt.toLocaleDateString('en', { weekday: 'short' }) : 'Today'}</b><small>${dt.toLocaleDateString('en', { day: 'numeric', month: 'short' })}</small></div>
      <i data-lucide="${ic}"></i><div>${label}<small>Rain ${fmt(d.pop, '%')}</small></div><span class="muted">${T(d.lo)}</span>
      <div class="rng"><i style="left:${(d.lo - min) / span * 100}%;width:${Math.max(6, (d.hi - d.lo) / span * 100)}%"></i></div><span class="hi">${T(d.hi)}</span></div>`;
  }).join('');
}
function renderSun() {
  const { rise, set, now } = S.w;
  if (!rise || !set) { $('#sun').innerHTML = '<p class="muted">Sunrise and sunset data is not available for this location.</p>'; return; }
  const r = new Date(rise), s = new Date(set), n = new Date(now), mins = Math.round((s - r) / 6e4);
  const pct = Math.min(100, Math.max(0, (n - r) / (s - r) * 100));
  $('#sun').innerHTML = `<div class="sunrow"><div><i data-lucide="sunrise"></i><div><b>${clock(rise)}</b><br><small>Sunrise</small></div></div>
    <div><i data-lucide="sun"></i><div><b>${Math.floor(mins / 60)}h ${mins % 60}m</b><br><small>Daylight</small></div></div>
    <div><i data-lucide="sunset"></i><div><b>${clock(set)}</b><br><small>Sunset</small></div></div></div>
    <div class="track" role="img" aria-label="Sun progress through the day"><i style="width:${pct}%"></i><i data-lucide="sun" style="left:${pct}%"></i></div>
    <small>Times shown in ${esc(place(S.place))} local time (${esc(S.w.tz)}).</small>`;
}
const listHTML = (arr, name) => arr.length ? arr.map((p, i) => `<div class="item"><button class="btn open" data-l="${name}" data-i="${i}"><i data-lucide="map-pin"></i>${esc(place(p))}</button>${name === 'favs' ? `<button class="btn" data-l="favs" data-rm="${i}" aria-label="Remove ${esc(p.name)} from favourites"><i data-lucide="trash-2"></i></button>` : ''}</div>`).join('') : '<p class="muted">Nothing here yet.</p>';
function renderLists() { $('#favs').innerHTML = listHTML(S.favs, 'favs'); $('#recent').innerHTML = listHTML(S.recent, 'recent'); icons(); }
function render() { renderHero(); renderAlerts(); renderHL(); renderHourly(); renderDaily(); renderSun(); renderLists(); }

// ---------- state changes ----------
function addRecent(p) {
  S.recent = [slim(p), ...S.recent.filter(r => pkey(r) !== pkey(p))].slice(0, 8);
  store.set('recent', S.recent); renderLists();
}
function toggleFav(p) {
  S.favs = isFav(p) ? S.favs.filter(f => pkey(f) !== pkey(p)) : [...S.favs, slim(p)];
  store.set('favs', S.favs); renderLists(); if (S.w) { renderHero(); icons(); }
}
function applyPrefs() {
  document.documentElement.dataset.theme = S.theme;
  $$('[data-u]').forEach(b => { const on = b.dataset.u === S.unit; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $$('[data-t]').forEach(b => { const on = b.dataset.t === S.theme; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const tb = $('#themeBtn'); tb.innerHTML = `<i data-lucide="${S.theme === 'dark' ? 'sun' : 'moon'}"></i>`;
  tb.setAttribute('aria-label', S.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'); icons();
}
function setPref(k, v) { S[k] = v; store.set(k, v); applyPrefs(); if (S.w) { render(); } }
const ACT = {
  geo: detect,
  setDef: () => { if (S.place) { S.def = slim(S.place); store.set('def', S.def); showMsg(`${S.place.name} is now your default location.`, 'info'); } },
  clrDef: () => { S.def = null; store.del('def'); showMsg('Default location cleared.', 'info'); },
  clrRecent: () => { S.recent = []; store.set('recent', []); renderLists(); },
  reset: () => { ['unit', 'theme', 'def'].forEach(store.del); S.unit = 'c'; S.theme = 'dark'; S.def = null; applyPrefs(); if (S.w) render(); showMsg('Preferences reset to defaults.', 'info'); }
};

// ---------- navigation ----------
function go(v) {
  if (!$(`#nav [data-go="${v}"]`)) v = 'home';
  $$('[data-v]').forEach(s => { s.hidden = !s.dataset.v.split(' ').includes(v); });
  $$('#nav button').forEach(b => { const on = b.dataset.go === v; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  document.body.classList.remove('open'); history.replaceState(null, '', '#' + v); window.scrollTo(0, 0);
}

// ---------- events ----------
document.addEventListener('click', e => {
  const t = e.target;
  if (!t.closest('.search')) closeSugg();
  let el;
  if ((el = t.closest('[data-go]'))) { e.preventDefault(); go(el.dataset.go); }
  else if ((el = t.closest('[data-act]'))) ACT[el.dataset.act]();
  else if ((el = t.closest('[data-u]'))) setPref('unit', el.dataset.u);
  else if ((el = t.closest('[data-t]'))) setPref('theme', el.dataset.t);
  else if (t.closest('#themeBtn')) setPref('theme', S.theme === 'dark' ? 'light' : 'dark');
  else if (t.closest('#favBtn') && S.place) toggleFav(S.place);
  else if ((el = t.closest('[data-l]'))) {
    const i = +(el.dataset.rm ?? el.dataset.i);
    if (el.dataset.rm !== undefined) { S.favs.splice(i, 1); store.set('favs', S.favs); renderLists(); if (S.w) { renderHero(); icons(); } }
    else { const p = (el.dataset.l === 'favs' ? S.favs : S.recent)[i]; go('home'); load(p); }
  }
});
$('#menuBtn').addEventListener('click', () => window.innerWidth >= 900 ? document.body.classList.toggle('collapsed') : document.body.classList.toggle('open'));
$('#scrim').addEventListener('click', () => document.body.classList.remove('open'));

// ---------- start ----------
$('#yr').textContent = new Date().getFullYear();
applyPrefs(); renderLists();
go((location.hash || '#home').slice(1));
load(S.def || LONDON, false);
}).catch(error => {
console.error('Configuration load failed', error);
const message = document.querySelector('#msg');
if (message) {
  message.textContent = 'Could not load app configuration. Please reload the page.';
  message.className = 'msg error';
  message.hidden = false;
}
});
