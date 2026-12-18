// Atlas Maker v0.2: a globe you can turn and zoom, built on MapLibre GL JS.
// Base map detail comes from OpenStreetMap vector tiles (OpenFreeMap), terrain from
// AWS Terrain Tiles, and past borders, mountain ranges and the place list from files in data/.
import * as maplibregl from '../lib/maplibre-gl.mjs';

// ---------- Settings you may want to change ----------
const TILES = 'https://tiles.openfreemap.org/planet';
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const GEOCODER = 'https://nominatim.openstreetmap.org/search';
const LOWZ = 5;
const YEARS = [-3000, -2000, -1500, -1000, -700, -500, -400, -323, -300, -200, -100, -1, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1279, 1300, 1400, 1492, 1500, 1530, 1600, 1650, 1700, 1715, 1783, 1800, 1815, 1878, 1880, 1900, 1914, 1920, 1930, 1938, 1945, 1960, 1994, 2000, 2010];
const COLORS = ['#14201A', '#B3261E', '#15803D', '#1D4ED8', '#C2410C', '#7E22CE', '#0E7490', '#FFFFFF'];
const SHAPES = ['circle', 'square', 'triangle', 'star', 'diamond'];
const FILLS = ['#F4D9C6', '#E3E8C8', '#EAD7E6', '#F3E7B8', '#D5EAD8', '#F0D4D4', '#E2D9EE', '#E8E0D0', '#F6E2C8', '#DDE6C0'];
const FONT = { r: ['Noto Sans Regular'], b: ['Noto Sans Bold'], i: ['Noto Sans Italic'] };
const STYLES = {
  textbook: { name: 'Textbook', land: '#F3F0E6', water: '#C9DFEC', river: '#4F8BC0', border: '#8A6E5E', ink: '#14201A', wood: '#D9E7C6', grass: '#E6EDCF', ice: '#FFFFFF', sand: '#F1E4BF', road: '#C8553D', rail: '#6B6B6B', mtn: '#8B6B4A', sea: '#3F6E95', band: '#D9C4E0', histAlpha: 0.75, swatch: ['#C9DFEC', '#F3F0E6'] },
  bw: { name: 'Black and white', land: '#FFFFFF', water: '#E6E6E6', river: '#7D7D7D', border: '#333333', ink: '#111111', wood: '#F1F1F1', grass: '#F6F6F6', ice: '#FFFFFF', sand: '#F3F3F3', road: '#555555', rail: '#777777', mtn: '#555555', sea: '#555555', band: '#D2D2D2', histAlpha: 0.35, swatch: ['#E6E6E6', '#FFFFFF'] },
  outline: { name: 'Blank outline', land: '#FFFFFF', water: '#FFFFFF', river: '#666666', border: '#222222', ink: '#111111', wood: '#FFFFFF', grass: '#FFFFFF', ice: '#FFFFFF', sand: '#FFFFFF', road: '#888888', rail: '#999999', mtn: '#666666', sea: '#666666', band: '#DDDDDD', histAlpha: 0, swatch: ['#FFFFFF', '#FFFFFF'], coast: true }
};

// ---------- State ----------
const defaultState = () => ({
  v: 2, title: 'Europe after the Congress of Vienna', lang: 'en', style: 'textbook', grat: false, legend: true, sources: true,
  camera: { center: [15, 48], zoom: 3.2, bearing: 0, pitch: 0 },
  layers: {
    borders: { on: true, mode: 'past', year: 1815, provinces: false, names: true, fill: false, look: 'band' },
    water: { on: true, seaFloor: false, rivers: true, riverNames: true, small: false, seaNames: true, hidden: [], onlyChosen: false, chosen: [] },
    terrain: { on: true, shade: 0.35, colors: false, three: false, exag: 1.5 },
    cover: { on: true, wood: true, ice: true, sand: true },
    mountains: { on: true, areas: true, names: true, peaks: false, hidden: [] },
    roads: { on: false, motorways: true, main: false, rail: false },
    places: {
      on: true, popOn: true, popMin: 1000000, capOn: true, majorOn: false, more: false, picks: [], hidden: [],
      icon: { shape: 'circle', color: '#14201A', filled: true, size: 6 },
      capIcon: { on: true, shape: 'star', color: '#14201A', filled: true, size: 8 }
    }
  },
  open: { places: true },
  labels: {},   // 'group:name' -> {text,size,bold,italic,hidden}
  icons: {},    // place key -> {shape,color,filled,size}
  drawings: []
});
let S = defaultState();
let tool = 'select', sel = null, pending = null, localQuery = '', remote = null, goList = null, nextId = 1;
const undo = [];
const data = { places: [], hist: null, histYear: null, visible: [] };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtPop = (n) => (n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n));
const yearText = (y) => (y < 0 ? -y + ' BC' : String(y));
function setStatus(t, ms) { $('status').textContent = t; if (ms) setTimeout(() => { if ($('status').textContent === t) $('status').textContent = ''; }, ms); }
function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }

// ---------- Language ----------
// 'Local' uses the name as written where the place is (OpenStreetMap's own 'name').
// Seas, mountain ranges and past countries have no single local language, so they stay in English then.
function nameExpr(intl) {
  const en = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']];
  const ko = ['coalesce', ['get', 'name:ko'], ['get', 'name']];
  if (S.lang === 'en') return en;
  if (S.lang === 'ko') return ko;
  if (S.lang === 'local') return intl ? en : ['coalesce', ['get', 'name'], en];
  return ['case', ['all', ['has', 'name:ko'], ['!=', en, ['get', 'name:ko']]], ['format', en, {}, '\n', {}, ['get', 'name:ko'], { 'font-scale': 0.85 }], en];
}
function nameIn(en, ko, local) { return S.lang === 'ko' ? ko || en : S.lang === 'local' ? local || en : en; }

// ---------- Icons drawn on a canvas, made on demand ----------
function shapePath(ctx, shape, c, r) {
  ctx.beginPath();
  if (shape === 'circle') ctx.arc(c, c, r, 0, Math.PI * 2);
  else if (shape === 'square') ctx.rect(c - r * 0.85, c - r * 0.85, r * 1.7, r * 1.7);
  else if (shape === 'diamond') { ctx.moveTo(c, c - r * 1.1); ctx.lineTo(c + r * 0.85, c); ctx.lineTo(c, c + r * 1.1); ctx.lineTo(c - r * 0.85, c); ctx.closePath(); }
  else if (shape === 'triangle') { ctx.moveTo(c, c - r * 1.05); ctx.lineTo(c + r * 1.05, c + r * 0.8); ctx.lineTo(c - r * 1.05, c + r * 0.8); ctx.closePath(); }
  else if (shape === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.48 : r * 1.15; ctx.lineTo(c + rr * Math.cos(a), c + rr * Math.sin(a)); } ctx.closePath(); }
  else if (shape === 'arrow') { ctx.moveTo(c, c - r); ctx.lineTo(c + r * 0.8, c + r * 0.7); ctx.lineTo(c, c + r * 0.3); ctx.lineTo(c - r * 0.8, c + r * 0.7); ctx.closePath(); }
}
function iconId(ic) { return `ic|${ic.shape}|${ic.color}|${ic.filled ? 1 : 0}`; }
function makeIcon(id) {
  const [, shape, color, filled] = id.split('|');
  const n = 64, ctx = Object.assign(document.createElement('canvas'), { width: n, height: n }).getContext('2d');
  shapePath(ctx, shape, n / 2, n * 0.36);
  ctx.lineJoin = 'round';
  if (filled === '1') { ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = color === '#FFFFFF' ? '#14201A' : '#FFFFFF'; ctx.stroke(); }
  else { ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.lineWidth = 7; ctx.strokeStyle = color === '#FFFFFF' ? '#14201A' : color; ctx.stroke(); }
  return ctx.getImageData(0, 0, n, n);
}
function shapeSvg(shape, color, filled) {
  const ctx = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }).getContext('2d');
  shapePath(ctx, shape, 20, 12); ctx.lineWidth = 3;
  if (filled) { ctx.fillStyle = color; ctx.fill(); if (color === '#FFFFFF') { ctx.strokeStyle = '#14201A'; ctx.stroke(); } }
  else { ctx.strokeStyle = color === '#FFFFFF' ? '#14201A' : color; ctx.stroke(); }
  return `<img src="${ctx.canvas.toDataURL()}" width="20" height="20" alt="">`;
}

// ---------- Data ----------
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' (' + r.status + ')'); return r.json(); }
async function loadBase() {
  const p = await getJSON('../data/places.json');
  // Korean names in the list are often official forms (서울특별시, 부산광역시); atlases use the short form
  const shortKo = (k) => (k ? k.replace(/(특별자치시|특별시|광역시|직할시)$/, '').replace(/^(.{2,})시$/, '$1') : k);
  // Same for Chinese and Japanese city names (東京都, 臺北市)
  const shortCJK = (k) => (k && /[\u3040-\u30ff\u4e00-\u9fff]/.test(k) ? k.replace(/^(.{2,})[市都府]$/, '$1') : k);
  data.places = p.rows.map((r) => ({ name: r[0], ko: shortKo(r[1]), local: shortKo(shortCJK(r[10] || '')) || r[0], at: [r[2], r[3]], pop: r[4], rank: r[5], capital: r[6] === 1, country: r[7], region: r[8], key: r[0] + '|' + r[7] }));
}
async function loadHist(year) {
  if (data.histYear === year) return;
  const topo = await getJSON(`../data/borders/${year}.json`);
  const fc = topojson.feature(topo, topo.objects[Object.keys(topo.objects)[0]]);
  const labels = [];
  for (const f of fc.features) {
    const p = f.properties; if (!p.NAME) continue;
    p.color = FILLS[hash(p.SUBJECTO || p.NAME) % FILLS.length];
    const pt = labelPoint(f.geometry); if (pt) labels.push({ type: 'Feature', properties: { name: p.NAME, 'name:en': p.NAME, area: pt[2] }, geometry: { type: 'Point', coordinates: [pt[0], pt[1]] } });
  }
  data.hist = fc; data.histLabels = { type: 'FeatureCollection', features: labels }; data.histYear = year;
}
function labelPoint(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  let best = null, bestA = 0;
  for (const poly of polys) {
    const ring = poly[0]; let a = 0, cx = 0, cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; a += f; cx += (ring[j][0] + ring[i][0]) * f; cy += (ring[j][1] + ring[i][1]) * f;
    }
    if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = [cx / (3 * a), cy / (3 * a)]; }
  }
  return best ? [best[0], best[1], bestA / 2] : null;
}
function graticule() {
  const f = [];
  for (let lon = -180; lon < 180; lon += 15) { const c = []; for (let lat = -85; lat <= 85; lat += 2.5) c.push([lon, lat]); f.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } }); }
  for (let lat = -75; lat <= 75; lat += 15) { const c = []; for (let lon = -180; lon <= 180; lon += 2.5) c.push([lon, lat]); f.push({ type: 'Feature', properties: { eq: lat === 0 }, geometry: { type: 'LineString', coordinates: c } }); }
  return { type: 'FeatureCollection', features: f };
}

// ---------- Places ----------
function placeReasons(p) {
  const L = S.layers.places, r = [];
  if (L.capOn && p.capital) r.push('capital');
  if (L.popOn && p.pop >= L.popMin) r.push('over ' + fmtPop(L.popMin));
  if (L.majorOn && p.rank <= 2) r.push('major');
  return r;
}
function isPick(key) { return S.layers.places.picks.some((x) => x.key === key); }
function placeShown(p) { const L = S.layers.places; return !L.hidden.includes(p.key) && (isPick(p.key) || placeReasons(p).length > 0); }
function iconFor(p) {
  const L = S.layers.places, o = S.icons[p.key] || {};
  const base = p.capital && L.capIcon.on ? L.capIcon : L.icon;
  return { shape: o.shape || base.shape, color: o.color || base.color, filled: o.filled ?? base.filled, size: o.size || base.size };
}
function placeFeatures() {
  const L = S.layers.places, out = [];
  const list = data.places.filter((p) => !isPick(p.key) && placeShown(p));
  const picks = L.picks.filter((p) => !L.hidden.includes(p.key)).map((pk) => data.places.find((p) => p.key === pk.key) || pk);
  for (const p of [...picks, ...list]) {
    const ic = iconFor(p), lab = S.labels['p:' + p.key] || {}, pick = isPick(p.key);
    out.push({ type: 'Feature', properties: {
      key: p.key, name: p.local || p.name, 'name:en': p.name, 'name:ko': p.ko || null, txt: lab.text || null,
      icon: iconId(ic), isz: ic.size / 12, ts: lab.size || (p.capital ? 14 : 12.5), tf: lab.bold ?? (p.capital || pick) ? (lab.italic ? 'bi' : 'b') : lab.italic ? 'i' : 'r',
      sort: pick ? -1e12 : -(p.pop || 0), pick: pick ? 1 : 0
    }, geometry: { type: 'Point', coordinates: p.at } });
  }
  data.visibleAll = [...picks, ...list];
  return { type: 'FeatureCollection', features: out };
}
function fontExpr() { return ['match', ['get', 'tf'], 'b', ['literal', FONT.b], 'bi', ['literal', FONT.b], 'i', ['literal', FONT.i], ['literal', FONT.r]]; }

// ---------- Label overrides for map labels (seas, rivers, countries, mountains) ----------
function lab(group, baseSize, baseFont, intl = false, field = 'name') {
  const key = ['coalesce', ['get', field], ''];
  const entries = Object.entries(S.labels).filter(([k]) => k.startsWith(group + ':')).map(([k, v]) => [k.slice(group.length + 1), v]);
  const sized = entries.filter(([, v]) => v.size), texted = entries.filter(([, v]) => v.text), styled = entries.filter(([, v]) => v.bold !== undefined || v.italic !== undefined);
  const fontOf = (v) => (v.bold ?? baseFont === 'b' ? FONT.b : v.italic ?? baseFont === 'i' ? FONT.i : FONT.r);
  return {
    size: sized.length ? ['match', key, ...sized.flatMap(([n, v]) => [n, v.size]), baseSize] : baseSize,
    font: styled.length ? ['match', key, ...styled.flatMap(([n, v]) => [n, ['literal', fontOf(v)]]), ['literal', FONT[baseFont]]] : ['literal', FONT[baseFont]],
    text: texted.length ? ['match', key, ...texted.flatMap(([n, v]) => [n, v.text]), nameExpr(intl)] : nameExpr(intl),
    hidden: entries.filter(([, v]) => v.hidden).map(([n]) => n)
  };
}
function notHidden(list, field = 'name') { return list.length ? ['!', ['in', ['coalesce', ['get', field], ''], ['literal', list]]] : true; }

// ---------- Drawings ----------
function curveCoords(a, b, bend) {
  let [x1, y1] = a, [x2, y2] = b;
  if (x2 - x1 > 180) x2 -= 360; else if (x1 - x2 > 180) x2 += 360;
  if (!bend) return [[x1, y1], [x2, y2]];
  const k = Math.cos(((y1 + y2) / 2) * Math.PI / 180), dx = (x2 - x1) * k, dy = y2 - y1;
  const cx = (x1 + x2) / 2 - (dy * bend) / k, cy = (y1 + y2) / 2 + dx * bend, out = [];
  for (let i = 0; i <= 48; i++) { const t = i / 48, u = 1 - t; out.push([u * u * x1 + 2 * u * t * cx + t * t * x2, u * u * y1 + 2 * u * t * cy + t * t * y2]); }
  return out;
}
function bearing(p, q) { const k = Math.cos(((p[1] + q[1]) / 2) * Math.PI / 180); return (Math.atan2((q[0] - p[0]) * k, q[1] - p[1]) * 180) / Math.PI; }
function drawingFeatures() {
  const lines = [], points = [];
  for (const d of S.drawings) {
    const props = { id: d.id, color: d.color, width: d.width, dash: d.dash, sel: sel && sel.type === 'drawing' && sel.id === d.id ? 1 : 0 };
    if (d.type === 'line' || d.type === 'curve') {
      const c = curveCoords(d.a, d.b, d.type === 'curve' ? d.bend : 0);
      lines.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: c } });
      const n = c.length;
      if (d.head === 'end' || d.head === 'both') points.push({ type: 'Feature', properties: { ...props, kind: 'head', rot: bearing(c[n - 2], c[n - 1]), hs: (0.55 + d.width * 0.12) }, geometry: { type: 'Point', coordinates: c[n - 1] } });
      if (d.head === 'both') points.push({ type: 'Feature', properties: { ...props, kind: 'head', rot: bearing(c[1], c[0]), hs: (0.55 + d.width * 0.12) }, geometry: { type: 'Point', coordinates: c[0] } });
    } else if (d.type === 'pin') {
      points.push({ type: 'Feature', properties: { ...props, kind: 'pin', icon: iconId({ shape: d.shape || 'circle', color: d.color, filled: true }), txt: d.text || '', ts: d.size || 13 }, geometry: { type: 'Point', coordinates: d.a } });
    } else if (d.type === 'text') {
      points.push({ type: 'Feature', properties: { ...props, kind: 'text', txt: d.text || 'Text', ts: d.size || 16, tf: d.bold ? (d.italic ? 'bi' : 'b') : d.italic ? 'i' : 'r' }, geometry: { type: 'Point', coordinates: d.a } });
    }
  }
  if (pending) points.push({ type: 'Feature', properties: { kind: 'pending' }, geometry: { type: 'Point', coordinates: pending } });
  return { lines: { type: 'FeatureCollection', features: lines }, points: { type: 'FeatureCollection', features: points } };
}

// Borders: a thin solid line over a soft, wide, see-through band (atlas style), or a plain dashed line
// The band is opaque and drawn under the hill shading, so the relief still shows through it
// and overlapping pieces of line don't make darker spots.
function borderBand(add, st, id, src, filter) {
  add({ id: id + '-band', type: 'line', source: src.source, ...(src.layer ? { 'source-layer': src.layer } : {}), filter, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': st.band, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 2.5, 6, 6, 10, 10] } });
}
function borderLine(add, st, id, src, filter, look) {
  const base = { type: 'line', source: src.source, ...(src.layer ? { 'source-layer': src.layer } : {}), filter };
  if (look === 'band') add({ id, ...base, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': st.border, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.5, 6, 0.9, 10, 1.4] } });
  else add({ id, ...base, layout: { 'line-join': 'round' }, paint: { 'line-color': st.border, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.6, 6, 1.3, 10, 2], 'line-dasharray': [3, 2] } });
}
const LAND2 = ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1], ['!=', ['get', 'disputed'], 1]];

// ---------- The map style, rebuilt from the state on every change ----------
function buildStyle() {
  const st = STYLES[S.style], L = S.layers, layers = [];
  const add = (l) => layers.push(l);
  const sources = {
    omt: { type: 'vector', url: TILES },
    dem: { type: 'raster-dem', tiles: [DEM], tileSize: 256, maxzoom: 14, encoding: 'terrarium', attribution: 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/">Mapzen / AWS Terrain Tiles</a>' },
    places: { type: 'geojson', data: placeFeatures() },
    mtnLabels: { type: 'geojson', data: '../data/mountain_labels.json' },
    mtnAreas: { type: 'geojson', data: '../data/mountain_areas.json' },
    riversLow: { type: 'geojson', data: '../data/rivers_low.json' },
    land: { type: 'geojson', data: '../data/land.json' },
    lakesLow: { type: 'geojson', data: '../data/lakes_low.json' },
    oceanLow: { type: 'geojson', data: '../data/ocean_low.json' },
    grat: { type: 'geojson', data: graticule() }
  };
  const dr = drawingFeatures();
  sources.drawLines = { type: 'geojson', data: dr.lines };
  sources.drawPoints = { type: 'geojson', data: dr.points };
  if (L.terrain.three) sources.dem3d = { type: 'raster-dem', tiles: [DEM], tileSize: 256, maxzoom: 14, encoding: 'terrarium' };
  const past = L.borders.on && L.borders.mode === 'past' && data.hist;
  if (past) { sources.hist = { type: 'geojson', data: data.hist }; sources.histLabels = { type: 'geojson', data: data.histLabels }; }

  // Below zoom 5 the sea comes from Natural Earth (the tile set's world-scale ocean is unreliable);
  // from zoom 5 it comes from the detailed OpenStreetMap water.
  add({ id: 'bg', type: 'background', paint: { 'background-color': st.land } });
  const W = L.water;
  const water = () => {
    const op = W.seaFloor ? 0.82 : 1;
    add({ id: 'ocean-low', type: 'fill', source: 'oceanLow', maxzoom: LOWZ, paint: { 'fill-color': st.water, 'fill-opacity': op } });
    add({ id: 'lakes-low', type: 'fill', source: 'lakesLow', maxzoom: LOWZ, paint: { 'fill-color': st.water, 'fill-opacity': op } });
    add({ id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', minzoom: LOWZ, filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': st.water, 'fill-opacity': op } });
    if (st.coast) { add({ id: 'coast-low', type: 'line', source: 'land', maxzoom: LOWZ, paint: { 'line-color': '#333', 'line-width': 0.7 } }); add({ id: 'coast', type: 'line', source: 'omt', 'source-layer': 'water', minzoom: LOWZ, paint: { 'line-color': '#333', 'line-width': 0.7 } }); }
  };
  if (L.terrain.on && L.terrain.colors) add({ id: 'relief', type: 'color-relief', source: 'dem', paint: { 'color-relief-opacity': 0.85, 'color-relief-color': ['interpolate', ['linear'], ['elevation'], -100, 'rgba(0,0,0,0)', 0, '#A9C98F', 200, '#CAD99B', 500, '#E9E0A7', 1000, '#DDBE8A', 2000, '#BE916A', 3000, '#9F7D69', 4500, '#E4E1DC', 6000, '#FFFFFF'] } });
  if (L.cover.on) {
    const cls = [L.cover.wood && 'wood', L.cover.wood && 'forest', L.cover.ice && 'ice', L.cover.ice && 'glacier', L.cover.sand && 'sand'].filter(Boolean);
    if (cls.length) add({ id: 'cover', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', cls]], paint: { 'fill-color': ['match', ['get', 'class'], ['wood', 'forest'], st.wood, ['ice', 'glacier'], st.ice, st.sand], 'fill-opacity': S.style === 'outline' ? 0 : 0.9 } });
  }
  if (W.seaFloor) water(); // sea drawn under the shading, so the sea floor shows
  if (L.borders.on && L.borders.look === 'band') {
    if (L.borders.mode === 'today') borderBand(add, st, 'borders', { source: 'omt', layer: 'boundary' }, LAND2);
    else if (past) borderBand(add, st, 'hist-line', { source: 'hist' }, true);
  }
  if (L.terrain.on && L.terrain.shade > 0) add({ id: 'shade', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': L.terrain.shade, 'hillshade-shadow-color': '#4A4237', 'hillshade-highlight-color': '#FFFFFF', 'hillshade-accent-color': '#5A5045' } });
  if (past) {
    if (L.borders.fill) add({ id: 'hist-fill', type: 'fill', source: 'hist', paint: { 'fill-color': ['coalesce', ['get', 'color'], 'rgba(0,0,0,0)'], 'fill-opacity': st.histAlpha * (L.terrain.on && L.terrain.colors ? 0.5 : 1) } });
    borderLine(add, st, 'hist-line', { source: 'hist' }, true, L.borders.look);
  }
  if (L.mountains.on && L.mountains.areas) add({ id: 'mtn-area', type: 'fill', source: 'mtnAreas', paint: { 'fill-color': st.mtn, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 2, 0.12, 7, 0.05] } });
  // Normally the sea goes above the shading and past borders, so the sea is flat and old coastlines disappear
  if (!W.seaFloor) water();
  const rl = lab('r', 11.5, 'i');
  const riverFilter = ['all', notHidden([...W.hidden, ...rl.hidden]), W.onlyChosen ? ['in', ['coalesce', ['get', 'name'], ''], ['literal', W.chosen]] : true];
  if (W.on && W.rivers) {
    add({ id: 'rivers-low', type: 'line', source: 'riversLow', maxzoom: 5, filter: ['all', riverFilter, ['<=', ['get', 'rank'], 7]], paint: { 'line-color': st.river, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.5, 5, 1.2] } });
    const cls = W.small ? ['river', 'canal', 'stream'] : ['river', 'canal'];
    add({ id: 'rivers', type: 'line', source: 'omt', 'source-layer': 'waterway', minzoom: 5, filter: ['all', ['in', ['get', 'class'], ['literal', cls]], ['!=', ['get', 'brunnel'], 'tunnel'], riverFilter], paint: { 'line-color': st.river, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, ['match', ['get', 'class'], 'river', 1.1, 0.5], 10, ['match', ['get', 'class'], 'river', 2.2, 0.9], 14, ['match', ['get', 'class'], 'river', 4, 1.5]] } });
  }
  if (L.roads.on) {
    const R = L.roads, cls = [R.motorways && 'motorway', R.motorways && 'trunk', R.main && 'primary', R.main && 'secondary'].filter(Boolean);
    if (cls.length) add({ id: 'roads', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['all', ['in', ['get', 'class'], ['literal', cls]], ['!=', ['get', 'ramp'], 1]], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': st.road, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, ['match', ['get', 'class'], ['motorway', 'trunk'], 0.8, 0.4], 10, ['match', ['get', 'class'], ['motorway', 'trunk'], 2.4, 1.2], 14, ['match', ['get', 'class'], ['motorway', 'trunk'], 5, 3]] } });
    if (R.rail) add({ id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['all', ['==', ['get', 'class'], 'rail'], ['!', ['has', 'service']]], paint: { 'line-color': st.rail, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 12, 1.6], 'line-dasharray': [4, 2] } });
  }
  if (L.borders.on && L.borders.mode === 'today') {
    borderLine(add, st, 'borders', { source: 'omt', layer: 'boundary' }, LAND2, L.borders.look);
    add({ id: 'borders-disputed', type: 'line', source: 'omt', 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1], ['==', ['get', 'disputed'], 1]], paint: { 'line-color': st.border, 'line-width': 1, 'line-dasharray': [2, 2] } });
    if (L.borders.provinces) add({ id: 'provinces', type: 'line', source: 'omt', 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': st.border, 'line-opacity': 0.6, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 10, 1.2], 'line-dasharray': [3, 2] } });
  }
  if (S.grat) add({ id: 'grat', type: 'line', source: 'grat', paint: { 'line-color': '#7A8A93', 'line-opacity': 0.45, 'line-width': ['case', ['==', ['get', 'eq'], true], 1.1, 0.6] } });

  // Labels
  const halo = { 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.6 };
  let seaLayer = null;
  if (W.on && W.seaNames) {
    const l = lab('s', ['match', ['get', 'class'], 'ocean', 15, 12.5], 'i', true);
    seaLayer = ({ id: 'sea-names', type: 'symbol', source: 'omt', 'source-layer': 'water_name', filter: ['all', ['in', ['get', 'class'], ['literal', ['ocean', 'sea', 'bay', 'strait', 'lake']]], notHidden(l.hidden)], layout: { 'text-field': l.text, 'text-font': l.font, 'text-size': l.size, 'text-letter-spacing': 0.08, 'text-max-width': 8 }, paint: { 'text-color': ['match', ['get', 'class'], 'lake', st.river, st.sea], ...halo } });
  }
  if (W.on && W.rivers && W.riverNames) {
    add({ id: 'river-names', type: 'symbol', source: 'omt', 'source-layer': 'waterway', minzoom: 5, filter: ['all', ['==', ['get', 'class'], 'river'], riverFilter], layout: { 'text-field': rl.text, 'text-font': rl.font, 'text-size': rl.size, 'symbol-placement': 'line', 'text-letter-spacing': 0.05, 'symbol-spacing': 400 }, paint: { 'text-color': st.river, ...halo } });
    add({ id: 'river-names-low', type: 'symbol', source: 'riversLow', maxzoom: 5, filter: ['all', riverFilter, ['<=', ['get', 'rank'], 4]], layout: { 'text-field': rl.text, 'text-font': rl.font, 'text-size': rl.size, 'symbol-placement': 'line', 'symbol-spacing': 500 }, paint: { 'text-color': st.river, ...halo } });
  }
  if (L.mountains.on && L.mountains.names) {
    const l = lab('m', 12, 'i');
    add({ id: 'mtn-names', type: 'symbol', source: 'mtnLabels', filter: notHidden([...L.mountains.hidden, ...l.hidden]), layout: { 'text-field': ['case', ['==', S.lang, 'ko'], ['coalesce', ['get', 'name_ko'], ['get', 'name']], ['get', 'name']], 'text-font': l.font, 'text-size': l.size, 'text-letter-spacing': 0.12, 'text-transform': 'uppercase', 'symbol-sort-key': ['get', 'rank'], 'text-max-width': 9 }, paint: { 'text-color': st.mtn, ...halo } });
    // Custom texts for mountain labels
    const custom = Object.entries(S.labels).filter(([k, v]) => k.startsWith('m:') && v.text);
    if (custom.length) layers[layers.length - 1].layout['text-field'] = ['match', ['get', 'name'], ...custom.flatMap(([k, v]) => [k.slice(2), v.text]), layers[layers.length - 1].layout['text-field']];
  }
  if (L.mountains.on && L.mountains.peaks) add({ id: 'peaks', type: 'symbol', source: 'omt', 'source-layer': 'mountain_peak', filter: ['==', ['get', 'class'], 'peak'], layout: { 'text-field': ['case', ['has', 'ele'], ['format', nameExpr(), {}, '\n', {}, ['concat', ['to-string', ['get', 'ele']], ' m'], { 'font-scale': 0.8 }], nameExpr()], 'text-font': ['literal', FONT.r], 'text-size': 11, 'text-offset': [0, 0.6], 'text-anchor': 'top', 'icon-image': iconId({ shape: 'triangle', color: st.mtn, filled: true }), 'icon-size': 0.4, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': st.mtn, ...halo } });
  if (L.borders.on && L.borders.names) {
    if (past) {
      const l = lab('c', ['interpolate', ['linear'], ['zoom'], 1, 10, 6, 15], 'r', true);
      add({ id: 'hist-names', type: 'symbol', source: 'histLabels', filter: notHidden(l.hidden), layout: { 'text-field': l.text, 'text-font': l.font, 'text-size': 12, 'text-transform': 'uppercase', 'text-letter-spacing': 0.12, 'text-max-width': 8, 'symbol-sort-key': ['-', 0, ['get', 'area']] }, paint: { 'text-color': '#6B4A3A', ...halo } });
      if (Object.keys(S.labels).some((k) => k.startsWith('c:') && S.labels[k].size)) layers[layers.length - 1].layout['text-size'] = l.size;
    } else if (L.borders.mode === 'today') {
      const l = lab('c', 12.5, 'r');
      add({ id: 'country-names', type: 'symbol', source: 'omt', 'source-layer': 'place', filter: ['all', ['==', ['get', 'class'], 'country'], notHidden(l.hidden)], layout: { 'text-field': l.text, 'text-font': l.font, 'text-size': l.size, 'text-transform': 'uppercase', 'text-letter-spacing': 0.12, 'text-max-width': 8, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': '#6B4A3A', ...halo } });
      if (L.borders.provinces) add({ id: 'province-names', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 4, filter: ['==', ['get', 'class'], 'state'], layout: { 'text-field': nameExpr(), 'text-font': ['literal', FONT.i], 'text-size': 11, 'text-max-width': 8 }, paint: { 'text-color': '#8A7468', ...halo } });
    }
  }
  if (L.places.on && L.places.more) add({ id: 'more-places', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 5, filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village']]], layout: { 'text-field': nameExpr(), 'text-font': ['literal', FONT.r], 'text-size': ['match', ['get', 'class'], 'city', 12, 'town', 11, 10], 'symbol-sort-key': ['get', 'rank'], 'icon-image': iconId({ shape: 'circle', color: '#5B6660', filled: true }), 'icon-size': 0.28, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.5 }, paint: { 'text-color': '#45504A' } });
  if (L.places.on) {
    const text = ['coalesce', ['get', 'txt'], nameExpr()];
    const base = { 'text-field': text, 'text-font': fontExpr(), 'text-size': ['get', 'ts'], 'icon-image': ['get', 'icon'], 'icon-size': ['get', 'isz'], 'icon-allow-overlap': true, 'text-variable-anchor': ['left', 'right', 'top', 'bottom', 'top-left', 'bottom-left'], 'text-radial-offset': 0.65, 'text-justify': 'auto', 'symbol-sort-key': ['get', 'sort'] };
    add({ id: 'places', type: 'symbol', source: 'places', filter: ['==', ['get', 'pick'], 0], layout: { ...base, 'text-optional': true }, paint: { 'text-color': st.ink } });
    if (seaLayer) { add(seaLayer); seaLayer = null; }
    add({ id: 'places-picked', type: 'symbol', source: 'places', filter: ['==', ['get', 'pick'], 1], layout: { ...base, 'text-allow-overlap': true }, paint: { 'text-color': st.ink } });
  }
  if (seaLayer) add(seaLayer);
  // Drawings on top
  for (const [dash, arr] of [['solid', null], ['dashed', [3, 2]], ['dotted', [0.1, 2]]]) {
    add({ id: 'draw-' + dash, type: 'line', source: 'drawLines', filter: ['==', ['get', 'dash'], dash], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], ...(arr ? { 'line-dasharray': arr } : {}) } });
  }
  add({ id: 'draw-sel', type: 'line', source: 'drawLines', filter: ['==', ['get', 'sel'], 1], paint: { 'line-color': '#15803D', 'line-width': ['+', ['get', 'width'], 6], 'line-opacity': 0.25 } });
  add({ id: 'draw-heads', type: 'symbol', source: 'drawPoints', filter: ['==', ['get', 'kind'], 'head'], layout: { 'icon-image': 'arrowhead', 'icon-size': ['get', 'hs'], 'icon-rotate': ['get', 'rot'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-color': ['get', 'color'] } });
  add({ id: 'draw-pins', type: 'symbol', source: 'drawPoints', filter: ['==', ['get', 'kind'], 'pin'], layout: { 'icon-image': ['get', 'icon'], 'icon-size': 0.6, 'icon-allow-overlap': true, 'text-field': ['get', 'txt'], 'text-font': ['literal', FONT.b], 'text-size': ['get', 'ts'], 'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-allow-overlap': true }, paint: { 'text-color': ['get', 'color'] } });
  add({ id: 'draw-text', type: 'symbol', source: 'drawPoints', filter: ['==', ['get', 'kind'], 'text'], layout: { 'text-field': ['get', 'txt'], 'text-font': fontExpr(), 'text-size': ['get', 'ts'], 'text-allow-overlap': true, 'text-ignore-placement': true, 'text-max-width': 14 }, paint: { 'text-color': ['get', 'color'] } });
  add({ id: 'draw-pending', type: 'circle', source: 'drawPoints', filter: ['==', ['get', 'kind'], 'pending'], paint: { 'circle-radius': 5, 'circle-color': '#15803D', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });

  const style = { version: 8, glyphs: GLYPHS, projection: { type: 'globe' }, sources, layers };
  if (L.terrain.three) style.terrain = { source: 'dem3d', exaggeration: L.terrain.exag };
  return style;
}

// ---------- Map ----------
const map = new maplibregl.Map({
  container: 'map', style: buildStyle(), center: S.camera.center, zoom: S.camera.zoom, maxPitch: 75,
  attributionControl: { compact: true },
  canvasContextAttributes: { preserveDrawingBuffer: true }, maxCanvasSize: [16384, 16384]
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
map.once('load', () => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
map.setMissingStyleImageResolver((id) => {
  if (map.hasImage(id)) return;
  if (id.startsWith('ic|')) map.addImage(id, makeIcon(id), { pixelRatio: 2 });
  else if (id === 'arrowhead') {
    const n = 48, ctx = Object.assign(document.createElement('canvas'), { width: n, height: n }).getContext('2d');
    shapePath(ctx, 'arrow', n / 2, n * 0.42); ctx.fillStyle = '#000'; ctx.fill();
    map.addImage('arrowhead', ctx.getImageData(0, 0, n, n), { pixelRatio: 2, sdf: true });
  }
});
map.on('error', (e) => { const m = e && e.error && e.error.message; if (m && !/aborted|AbortError/i.test(m)) console.warn('Map:', m); });
let styleTimer = null;
function refresh() { clearTimeout(styleTimer); styleTimer = setTimeout(() => { map.setStyle(buildStyle(), { diff: true }); afterChange(); }, 30); }
function refreshData() {
  const dr = drawingFeatures();
  const set = (id, d) => { const s = map.getSource(id); if (s) s.setData(d); };
  set('drawLines', dr.lines); set('drawPoints', dr.points); set('places', placeFeatures());
  afterChange();
}
function afterChange() { renderOverlay(); updateVisible(); }

// ---------- Title, legend, sources line ----------
function legendItems() {
  const st = STYLES[S.style], L = S.layers, out = [];
  if (L.borders.on) out.push([L.borders.look === 'band' ? `<i style="border-top:1px solid ${st.border};height:0;box-shadow:0 0 0 3px ${st.band}"></i>` : `<i style="border-top:2px dashed ${st.border};height:0"></i>`, L.borders.mode === 'past' ? 'Border, ' + yearText(L.borders.year) : 'Country border']);
  if (L.water.on && L.water.rivers) out.push([`<i style="border-top:2px solid ${st.river};height:0"></i>`, 'River']);
  if (L.roads.on && (L.roads.motorways || L.roads.main)) out.push([`<i style="border-top:2px solid ${st.road};height:0"></i>`, 'Highway']);
  if (L.roads.on && L.roads.rail) out.push([`<i style="border-top:2px dashed ${st.rail};height:0"></i>`, 'Railway']);
  if (L.mountains.on && L.mountains.areas) out.push([`<i class="legendswatch" style="background:${st.mtn};opacity:.3"></i>`, 'Mountain range']);
  if (L.terrain.on && L.terrain.colors) out.push([`<i class="legendswatch" style="background:linear-gradient(90deg,#A9C98F,#E9E0A7,#BE916A,#E4E1DC)"></i>`, 'Low to high ground']);
  if (L.places.on) {
    if (L.places.capIcon.on && L.places.capOn) out.push([shapeSvg(L.places.capIcon.shape, L.places.capIcon.color, L.places.capIcon.filled), 'Capital']);
    out.push([shapeSvg(L.places.icon.shape, L.places.icon.color, L.places.icon.filled), 'City']);
  }
  return out;
}
function sourcesText() {
  const L = S.layers, parts = ['Map data © OpenStreetMap contributors, OpenMapTiles, Natural Earth'];
  if (L.borders.on && L.borders.mode === 'past') parts.push('borders ' + yearText(L.borders.year) + ' from historical-basemaps (approximate)');
  if (L.terrain.on) parts.push('terrain: AWS Terrain Tiles');
  return parts.join('; ') + '.';
}
function renderOverlay() {
  $('mapTitle').textContent = S.title;
  $('legend').innerHTML = S.legend ? legendItems().map(([i, t]) => `<div>${i}<span>${esc(t)}</span></div>`).join('') : '';
  $('credits').textContent = S.sources ? sourcesText() : '';
}

// ---------- Tools ----------
const TOOLS = [['select', 'Select'], ['pin', 'Pin'], ['text', 'Text'], ['line', 'Line'], ['curve', 'Curved arrow']];
const draft = { color: '#B3261E', dash: 'solid', head: 'end', width: 3 };
function setTool(t) {
  tool = t; pending = null;
  $('tools').innerHTML = TOOLS.map(([k, n]) => `<button data-tool="${k}" class="${tool === k ? 'on' : ''}">${n}</button>`).join('') +
    `<span class="hint" style="margin-left:auto;align-self:center">${tool === 'select' ? 'Drag to turn the globe, scroll to zoom, click to select.' : tool === 'line' || tool === 'curve' ? 'Click the start, then the end.' : 'Click on the map to place it.'}</span>`;
  $('tools').querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  $('mapwrap').classList.toggle('drawing', tool !== 'select');
  const sb = $('stylebar');
  if (tool === 'line' || tool === 'curve') {
    sb.hidden = false;
    sb.innerHTML = ['solid', 'dashed', 'dotted'].map((d) => `<button class="chip ${draft.dash === d ? 'on' : ''}" data-dash="${d}">${d[0].toUpperCase() + d.slice(1)}</button>`).join('') +
      [['none', 'No arrow'], ['end', 'Arrow at end'], ['both', 'Both ends']].map(([h, n]) => `<button class="chip ${draft.head === h ? 'on' : ''}" data-head="${h}">${n}</button>`).join('') +
      `<label class="row" style="gap:6px">Colour<input type="color" id="dColor" value="${draft.color}"></label><label class="row" style="gap:6px">Width<input type="range" id="dWidth" min="1" max="8" value="${draft.width}" style="width:90px"></label>`;
    sb.querySelectorAll('[data-dash]').forEach((b) => (b.onclick = () => { draft.dash = b.dataset.dash; setTool(tool); }));
    sb.querySelectorAll('[data-head]').forEach((b) => (b.onclick = () => { draft.head = b.dataset.head; setTool(tool); }));
    $('dColor').oninput = (e) => (draft.color = e.target.value);
    $('dWidth').oninput = (e) => (draft.width = +e.target.value);
  } else sb.hidden = true;
  if (map.getSource('drawPoints')) refreshData();
}
function addDrawing(d) { d.id = nextId++; S.drawings.push(d); undo.push(d.id); select({ type: 'drawing', id: d.id }); refreshData(); }

const CLICKABLE = ['draw-text', 'draw-pins', 'draw-solid', 'draw-dashed', 'draw-dotted', 'draw-heads', 'places-picked', 'places', 'hist-names', 'country-names', 'sea-names', 'river-names', 'river-names-low', 'mtn-names', 'rivers', 'rivers-low'];
map.on('click', (e) => {
  const ll = [+e.lngLat.lng.toFixed(5), +e.lngLat.lat.toFixed(5)];
  if (tool === 'pin') { addDrawing({ type: 'pin', a: ll, color: draft.color, text: '', shape: 'circle' }); return setTool('select'); }
  if (tool === 'text') { addDrawing({ type: 'text', a: ll, color: '#14201A', text: 'Text', size: 16 }); return setTool('select'); }
  if (tool === 'line' || tool === 'curve') {
    if (!pending) { pending = ll; refreshData(); return; }
    addDrawing({ type: tool, a: pending, b: ll, color: draft.color, dash: draft.dash, head: draft.head, width: draft.width, bend: tool === 'curve' ? 0.3 : 0 });
    pending = null; return setTool('select');
  }
  const layers = CLICKABLE.filter((id) => map.getLayer(id));
  const box = [[e.point.x - 5, e.point.y - 5], [e.point.x + 5, e.point.y + 5]];
  const f = map.queryRenderedFeatures(box, { layers })[0];
  if (!f) { sel = null; refreshData(); return renderInspector(); }
  const id = f.layer.id, p = f.properties;
  if (id.startsWith('draw-')) select({ type: 'drawing', id: p.id });
  else if (id.startsWith('places')) select({ type: 'place', key: p.key });
  else if (id === 'rivers' || id === 'rivers-low' || id.startsWith('river-names')) select({ type: 'river', name: p.name || '', label: p['name:en'] || p.name_en || p.name || '' });
  else {
    const group = { 'hist-names': 'c', 'country-names': 'c', 'sea-names': 's', 'mtn-names': 'm' }[id];
    select({ type: 'label', key: group + ':' + (p.name || ''), shown: p['name:en'] || p.name_en || p.name || '' });
  }
});
function select(s) { sel = s; refreshData(); renderInspector(); }

// ---------- Inspector ----------
function labelEditor(key, shownName) {
  const o = S.labels[key] || {};
  return `<label class="field">Label text<input class="txt" id="insText" value="${esc(o.text ?? '')}" placeholder="${esc(shownName)}"></label>
    <div class="row"><button class="chip ${o.bold ? 'on' : ''}" id="insBold"><b>B</b> Bold</button><button class="chip ${o.italic ? 'on' : ''}" id="insItalic"><i>I</i> Italic</button>
    <label class="check" style="margin-left:auto">Size<input type="number" class="txt" id="insSize" min="6" max="48" value="${o.size || ''}" placeholder="auto" style="width:70px;padding:4px 6px"></label></div>
    <button class="chip" id="insReset">Reset label</button>`;
}
function bindLabelEditor(key, then) {
  const upd = (patch) => { S.labels[key] = { ...(S.labels[key] || {}), ...patch }; for (const k of Object.keys(S.labels[key])) if (S.labels[key][k] === '' || S.labels[key][k] === null) delete S.labels[key][k]; then(); };
  $('insText').onchange = (e) => upd({ text: e.target.value.trim() || null });
  $('insBold').onclick = () => upd({ bold: !(S.labels[key] || {}).bold });
  $('insItalic').onclick = () => upd({ italic: !(S.labels[key] || {}).italic });
  $('insSize').onchange = (e) => upd({ size: +e.target.value || null });
  $('insReset').onclick = () => { const h = (S.labels[key] || {}).hidden; S.labels[key] = h ? { hidden: true } : {}; then(); };
}
function renderInspector() {
  const box = $('inspector');
  let html = '<h2>Selected</h2>';
  if (!sel) { box.innerHTML = html + '<p class="hint">Click a place, a label, a river or a drawing on the map to edit it here.</p>'; return; }
  if (sel.type === 'place') {
    const p = data.places.find((x) => x.key === sel.key) || S.layers.places.picks.find((x) => x.key === sel.key);
    if (!p) { sel = null; return renderInspector(); }
    const ic = iconFor(p);
    html += `<p><b>${esc(nameIn(p.name, p.ko, p.local))}</b><br><span class="hint">${esc([p.region, p.country].filter(Boolean).join(', '))}${p.pop ? ' · ' + fmtPop(p.pop) : ''}</span></p>
      ${labelEditor('p:' + p.key, nameIn(p.name, p.ko, p.local))}<div class="sub">Icon for this place</div>${iconPicker('ins', ic)}
      <div class="row"><button class="chip" id="insIconReset">Use layer icon</button><button class="chip danger" id="insHide">Hide this place</button></div>`;
    box.innerHTML = html;
    bindLabelEditor('p:' + p.key, () => { refreshData(); renderInspector(); });
    bindIconPicker('ins', (patch) => { S.icons[p.key] = { ...ic, ...(S.icons[p.key] || {}), ...patch }; refreshData(); renderInspector(); });
    $('insIconReset').onclick = () => { delete S.icons[p.key]; refreshData(); renderInspector(); };
    $('insHide').onclick = () => { const L = S.layers.places; L.hidden.push(p.key); L.picks = L.picks.filter((x) => x.key !== p.key); sel = null; refreshData(); renderInspector(); updatePanels(); };
  } else if (sel.type === 'label') {
    const group = sel.key.split(':')[0];
    html += `<p><b>${esc(sel.shown)}</b><br><span class="hint">${{ c: 'Country label', s: 'Sea or lake label', m: 'Mountain range label' }[group]}</span></p>${labelEditor(sel.key, sel.shown)}<button class="chip danger" id="insHide">Hide this label</button>`;
    box.innerHTML = html;
    bindLabelEditor(sel.key, () => { refresh(); renderInspector(); });
    $('insHide').onclick = () => { S.labels[sel.key] = { ...(S.labels[sel.key] || {}), hidden: true }; sel = null; refresh(); renderInspector(); updatePanels(); };
  } else if (sel.type === 'river') {
    const W = S.layers.water, key = 'r:' + sel.name, chosen = W.chosen.includes(sel.name);
    html += `<p><b>${esc(sel.label || 'Unnamed river')}</b><br><span class="hint">River</span></p>${labelEditor(key, sel.label)}
      <div class="row"><button class="chip danger" id="rvHide">Hide this river</button><button class="chip ${chosen ? 'on' : ''}" id="rvChoose">${chosen ? 'In my chosen rivers' : 'Add to my chosen rivers'}</button></div>`;
    box.innerHTML = html;
    bindLabelEditor(key, () => { refresh(); renderInspector(); });
    $('rvHide').onclick = () => { W.hidden.push(sel.name); W.chosen = W.chosen.filter((x) => x !== sel.name); sel = null; refresh(); renderInspector(); updatePanels(); };
    $('rvChoose').onclick = () => { W.chosen = chosen ? W.chosen.filter((x) => x !== sel.name) : [...W.chosen, sel.name]; refresh(); renderInspector(); updatePanels(); };
  } else if (sel.type === 'drawing') {
    const d = S.drawings.find((x) => x.id === sel.id);
    if (!d) { sel = null; return renderInspector(); }
    const upd = (patch) => { Object.assign(d, patch); refreshData(); renderInspector(); };
    html += `<p><b>${{ pin: 'Pin', text: 'Text', line: 'Line', curve: 'Curved arrow' }[d.type]}</b></p>`;
    if (d.type === 'text' || d.type === 'pin') html += `<label class="field">Text<input class="txt" id="dText" value="${esc(d.text)}"></label>
      <label class="check">Size<input type="range" id="dSize" min="9" max="40" value="${d.size || 14}"></label>`;
    if (d.type === 'text') html += `<div class="row"><button class="chip ${d.bold ? 'on' : ''}" id="dBold"><b>B</b> Bold</button><button class="chip ${d.italic ? 'on' : ''}" id="dItalic"><i>I</i> Italic</button></div>`;
    html += `<div class="field">Colour<div class="iconrow">${COLORS.map((c) => `<button class="swatch ${d.color === c ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}<input type="color" id="dCol" value="${d.color}" aria-label="Custom colour"></div></div>`;
    if (d.type === 'pin') html += `<div class="field">Shape<div class="iconrow">${SHAPES.map((s) => `<button class="iconbtn ${(d.shape || 'circle') === s ? 'on' : ''}" data-shape="${s}">${shapeSvg(s, d.color, true)}</button>`).join('')}</div></div>`;
    if (d.type === 'line' || d.type === 'curve') {
      html += `<div class="row">${['solid', 'dashed', 'dotted'].map((x) => `<button class="chip ${d.dash === x ? 'on' : ''}" data-dash="${x}">${x[0].toUpperCase() + x.slice(1)}</button>`).join('')}</div>
        <div class="row">${[['none', 'No arrow'], ['end', 'Arrow at end'], ['both', 'Both ends']].map(([h, n]) => `<button class="chip ${d.head === h ? 'on' : ''}" data-head="${h}">${n}</button>`).join('')}</div>
        <label class="check">Width<input type="range" id="dW" min="1" max="10" value="${d.width}"></label>`;
      if (d.type === 'curve') html += `<label class="check">Bend<input type="range" id="dBend" min="-0.8" max="0.8" step="0.05" value="${d.bend}"></label>`;
    }
    html += `<button class="chip danger" id="dDel">Delete</button>`;
    box.innerHTML = html;
    box.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => upd({ color: b.dataset.c })));
    box.querySelectorAll('[data-dash]').forEach((b) => (b.onclick = () => upd({ dash: b.dataset.dash })));
    box.querySelectorAll('[data-head]').forEach((b) => (b.onclick = () => upd({ head: b.dataset.head })));
    box.querySelectorAll('[data-shape]').forEach((b) => (b.onclick = () => upd({ shape: b.dataset.shape })));
    if ($('dCol')) $('dCol').onchange = (e) => upd({ color: e.target.value });
    if ($('dText')) $('dText').onchange = (e) => upd({ text: e.target.value });
    if ($('dSize')) $('dSize').onchange = (e) => upd({ size: +e.target.value });
    if ($('dBold')) $('dBold').onclick = () => upd({ bold: !d.bold });
    if ($('dItalic')) $('dItalic').onclick = () => upd({ italic: !d.italic });
    if ($('dW')) $('dW').onchange = (e) => upd({ width: +e.target.value });
    if ($('dBend')) $('dBend').oninput = (e) => { d.bend = +e.target.value; refreshData(); };
    $('dDel').onclick = () => { S.drawings = S.drawings.filter((x) => x.id !== d.id); sel = null; refreshData(); renderInspector(); };
  }
}
function iconPicker(id, ic) {
  return `<div class="field">Shape<div class="iconrow">${SHAPES.map((s) => `<button class="iconbtn ${ic.shape === s ? 'on' : ''}" data-${id}-shape="${s}" aria-label="${s}">${shapeSvg(s, ic.color, ic.filled)}</button>`).join('')}</div></div>
    <div class="field">Colour<div class="iconrow">${COLORS.map((c) => `<button class="swatch ${ic.color === c ? 'on' : ''}" data-${id}-color="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}<input type="color" data-${id}-custom value="${ic.color}" aria-label="Custom colour"></div></div>
    <div class="row"><button class="chip ${ic.filled ? 'on' : ''}" data-${id}-fill="1">Filled</button><button class="chip ${!ic.filled ? 'on' : ''}" data-${id}-fill="0">Outline</button>
    <label class="check" style="margin-left:auto">Size<input type="range" min="3" max="14" value="${ic.size}" data-${id}-size style="width:80px"></label></div>`;
}
function bindIconPicker(id, set) {
  document.querySelectorAll(`[data-${id}-shape]`).forEach((b) => (b.onclick = () => set({ shape: b.getAttribute(`data-${id}-shape`) })));
  document.querySelectorAll(`[data-${id}-color]`).forEach((b) => (b.onclick = () => set({ color: b.getAttribute(`data-${id}-color`) })));
  document.querySelectorAll(`[data-${id}-custom]`).forEach((b) => (b.onchange = () => set({ color: b.value.toUpperCase() })));
  document.querySelectorAll(`[data-${id}-fill]`).forEach((b) => (b.onclick = () => set({ filled: b.getAttribute(`data-${id}-fill`) === '1' })));
  document.querySelectorAll(`[data-${id}-size]`).forEach((b) => (b.onchange = () => set({ size: +b.value })));
}

// ---------- Search (places list, and the whole world through OpenStreetMap's search) ----------
function searchLocal(q) {
  q = q.trim().toLowerCase(); if (q.length < 2) return [];
  const starts = [], has = [];
  for (const p of data.places) {
    const n = p.name.toLowerCase(), k = (p.ko || '').toLowerCase();
    if (n.startsWith(q) || k.startsWith(q)) starts.push(p); else if (n.includes(q) || k.includes(q)) has.push(p);
  }
  return [...starts.sort((a, b) => b.pop - a.pop), ...has.sort((a, b) => b.pop - a.pop)].slice(0, 8);
}
let lastGeo = 0;
async function searchWorld(q) {
  const wait = 1100 - (Date.now() - lastGeo); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); // at most one search a second
  lastGeo = Date.now();
  const url = `${GEOCODER}?format=jsonv2&limit=8&namedetails=1&addressdetails=1&accept-language=en&q=${encodeURIComponent(q)}`;
  const r = await fetch(url); if (!r.ok) throw new Error('Search failed (' + r.status + ')');
  return (await r.json()).map((x) => {
    const nd = x.namedetails || {}, a = x.address || {};
    return { key: 'osm:' + x.osm_type + x.osm_id, name: nd['name:en'] || x.name || x.display_name.split(',')[0], ko: nd['name:ko'] || null, local: nd.name || x.name || null, at: [+(+x.lon).toFixed(5), +(+x.lat).toFixed(5)], country: a.country || '', region: a.state || a.region || '', kind: x.type, bbox: x.boundingbox && x.boundingbox.map(Number) };
  });
}
$('goForm').onsubmit = async (e) => {
  e.preventDefault(); const q = $('goInput').value.trim(); if (q.length < 2) return;
  $('goResults').innerHTML = '<p class="hint">Searching…</p>';
  try { goList = await searchWorld(q); } catch (err) { goList = []; $('goResults').innerHTML = `<p class="hint">${esc(err.message)}</p>`; return; }
  $('goResults').innerHTML = goList.length ? `<div class="results">${goList.map((p, i) => `<button data-go="${i}">${esc(nameIn(p.name, p.ko, p.local))}<small>${esc([p.kind, p.region, p.country].filter(Boolean).join(' · '))}</small></button>`).join('')}</div>` : '<p class="hint">Nothing found.</p>';
  $('goResults').querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => {
    const p = goList[+b.dataset.go], bb = p.bbox;
    if (bb && Math.abs(bb[1] - bb[0]) > 0.01) map.fitBounds([[bb[2], bb[0]], [bb[3], bb[1]]], { padding: 60, maxZoom: 11, duration: 1800 });
    else map.flyTo({ center: p.at, zoom: 9, duration: 1800 });
    $('goResults').innerHTML = '';
  }));
};

// ---------- Left panel: layers ----------
function layerHead(key, name, count) {
  const on = S.layers[key].on, open = !!S.open[key];
  return `<div class="lhead"><span class="name">${name}</span><span class="count">${esc(count || '')}</span>
    <button class="more" data-open="${key}" aria-expanded="${open}" aria-label="Options for ${name}">${open ? '▴' : '▾'}</button>
    <button class="sw ${on ? 'on' : ''}" data-toggle="${key}" aria-pressed="${on}" aria-label="Show ${name}"><span></span></button></div>`;
}
const chk = (path, label, on) => `<label class="check"><input type="checkbox" data-opt="${path}" ${on ? 'checked' : ''}>${label}</label>`;
function updatePanels() {
  const L = S.layers, el = $('layers'), scroller = $('left'), scroll = scroller.scrollTop;
  let h = '';
  // Borders
  const B = L.borders, yi = Math.max(0, YEARS.indexOf(B.year));
  h += `<div class="layer">${layerHead('borders', 'Borders', B.mode === 'past' ? yearText(B.year) : 'today')}`;
  if (S.open.borders) h += `<div class="lbody">
      <div class="seg" style="align-self:flex-start;margin-top:8px"><button data-bmode="today" class="${B.mode === 'today' ? 'on' : ''}">Today</button><button data-bmode="past" class="${B.mode === 'past' ? 'on' : ''}">In history</button></div>
      ${B.mode === 'past' ? `<div class="year"><div class="yearRow"><span>Year</span><strong>${yearText(B.year)}</strong></div><input id="year" type="range" min="0" max="${YEARS.length - 1}" value="${yi}" aria-label="Year"><span class="hint">49 snapshots from 3000 BC to 2010. Past borders are approximate.</span></div>` : chk('borders.provinces', 'Provinces and states', B.provinces)}
      <div class="row"><span class="hint">Line</span><button class="chip ${B.look === 'band' ? 'on' : ''}" data-blook="band">Solid with soft band</button><button class="chip ${B.look === 'dashed' ? 'on' : ''}" data-blook="dashed">Dashed</button></div>
      ${B.mode === 'past' ? chk('borders.fill', 'Colour each country', B.fill) : ''}${chk('borders.names', 'Country names', B.names)}</div>`;
  h += '</div>';
  // Water
  const W = L.water;
  h += `<div class="layer">${layerHead('water', 'Rivers, lakes and seas', '')}`;
  if (S.open.water) h += `<div class="lbody">${chk('water.rivers', 'Rivers', W.rivers)}${chk('water.small', 'Small streams too (when zoomed in)', W.small)}${chk('water.riverNames', 'River names', W.riverNames)}${chk('water.seaNames', 'Sea, ocean and lake names', W.seaNames)}${chk('water.seaFloor', 'Show the shape of the sea floor (shading)', W.seaFloor)}
      ${chk('water.onlyChosen', 'Show only my chosen rivers', W.onlyChosen)}
      <span class="hint">Click a river on the map to hide it or add it to your chosen rivers.</span>
      <div class="pills">${W.chosen.map((n) => `<span class="pill">${esc(n)}<button data-unchoose="${esc(n)}" aria-label="Remove">×</button></span>`).join('')}${W.hidden.map((n) => `<span class="pill off">${esc(n)}<button data-unhideriver="${esc(n)}" aria-label="Show again">×</button></span>`).join('')}</div></div>`;
  h += '</div>';
  // Terrain
  const T = L.terrain;
  h += `<div class="layer">${layerHead('terrain', 'Terrain', '')}`;
  if (S.open.terrain) h += `<div class="lbody"><label class="check">Shading<input type="range" id="shade" min="0" max="1" step="0.05" value="${T.shade}"></label>
      ${chk('terrain.colors', 'Colours by height (green lowlands to brown mountains)', T.colors)}
      ${chk('terrain.three', '3D mountains (tilt the map to see them)', T.three)}
      ${T.three ? `<label class="check">Height ×<input type="range" id="exag" min="1" max="4" step="0.25" value="${T.exag}"></label>` : ''}</div>`;
  h += '</div>';
  // Land cover
  const C = L.cover;
  h += `<div class="layer">${layerHead('cover', 'Forests, ice and deserts', '')}`;
  if (S.open.cover) h += `<div class="lbody">${chk('cover.wood', 'Forests', C.wood)}${chk('cover.ice', 'Ice and glaciers', C.ice)}${chk('cover.sand', 'Sand and deserts', C.sand)}</div>`;
  h += '</div>';
  // Mountains
  const M = L.mountains;
  h += `<div class="layer">${layerHead('mountains', 'Mountain ranges', '')}`;
  if (S.open.mountains) h += `<div class="lbody">${chk('mountains.areas', 'Shade the ranges', M.areas)}${chk('mountains.names', 'Range names', M.names)}${chk('mountains.peaks', 'Peaks with heights (when zoomed in)', M.peaks)}
      <span class="hint">Click a range name on the map to restyle or hide it.</span></div>`;
  h += '</div>';
  // Roads
  const R = L.roads;
  h += `<div class="layer">${layerHead('roads', 'Highways and railways', '')}`;
  if (S.open.roads) h += `<div class="lbody">${chk('roads.motorways', 'Highways (motorways)', R.motorways)}${chk('roads.main', 'Main roads', R.main)}${chk('roads.rail', 'Railways', R.rail)}<span class="hint">Today's roads and railways only.</span></div>`;
  h += '</div>';
  // Places
  const P = L.places, vis = data.visible;
  h += `<div class="layer">${layerHead('places', 'Places', vis.length + ' in view')}`;
  if (S.open.places) {
    const results = searchLocal(localQuery);
    h += `<div class="lbody"><span class="hint">Show places that match any of these</span>
      <label class="check"><input type="checkbox" data-opt="places.popOn" ${P.popOn ? 'checked' : ''}>Population over</label>
      <div class="row" style="padding-left:24px"><input type="number" id="popMin" class="txt" min="0" step="100000" value="${P.popMin}" style="width:120px;padding:6px 8px">
        ${[[500000, '500k'], [1000000, '1M'], [5000000, '5M']].map(([v, t]) => `<button class="chip ${P.popMin === v ? 'on' : ''}" data-pop="${v}">${t}</button>`).join('')}</div>
      ${chk('places.capOn', "Capitals (today's)", P.capOn)}${chk('places.majorOn', 'Major cities (atlas importance rank)', P.majorOn)}
      ${chk('places.more', 'All towns and villages as you zoom in (names only)', P.more)}
      <span class="hint" style="margin-top:6px">Your picks always show, whatever the filters</span>
      <div class="pills">${P.picks.map((p) => `<span class="pill">${esc(nameIn(p.name, p.ko, p.local))}<button data-unpick="${esc(p.key)}" aria-label="Remove">×</button></span>`).join('')}${P.hidden.map((k) => `<span class="pill off">${esc(k.split('|')[0])}<button data-unhide="${esc(k)}" aria-label="Show again">×</button></span>`).join('')}</div>
      <form class="search" id="pickForm"><input id="placeSearch" type="search" placeholder="Add a place: type a name" value="${esc(localQuery)}" autocomplete="off"></form>
      ${results.length ? `<div class="results">${results.map((p) => `<button data-pick="${esc(p.key)}">${esc(nameIn(p.name, p.ko, p.local))}<small>${esc([p.region, p.country].filter(Boolean).join(', '))}${p.pop ? ' · ' + fmtPop(p.pop) : ''}</small></button>`).join('')}</div>` : ''}
      ${localQuery.trim().length >= 2 ? `<button class="chip" id="worldSearch">Search every place in the world for “${esc(localQuery.trim())}”</button>` : ''}
      ${remote ? (remote.length ? `<div class="results">${remote.map((p, i) => `<button data-rpick="${i}">${esc(nameIn(p.name, p.ko, p.local))}<small>${esc([p.kind, p.region, p.country].filter(Boolean).join(' · '))}</small></button>`).join('')}</div>` : '<p class="hint">Nothing found.</p>') : ''}
      <div class="sub">Icons</div>
      ${iconPicker('lay', P.icon)}
      ${chk('places.capIcon.on', 'Different icon for capitals', P.capIcon.on)}
      ${P.capIcon.on ? iconPicker('cap', P.capIcon) : ''}
      <span class="hint" style="margin-top:6px">In view now</span>
      <div class="list">${vis.slice(0, 150).map((p) => `<div class="check"><span>${esc(nameIn(p.name, p.ko, p.local))}</span><span class="why">${isPick(p.key) ? 'your pick' : placeReasons(p).join(', ')}</span><button class="chip" style="min-height:24px" data-hide="${esc(p.key)}">Hide</button></div>`).join('') || '<p class="hint">None in view.</p>'}</div></div>`;
  }
  h += '</div>';
  el.innerHTML = h;
  scroller.scrollTop = scroll;

  el.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => { const k = b.dataset.toggle; S.layers[k].on = !S.layers[k].on; if (S.layers[k].on) S.open[k] = true; refresh(); updatePanels(); }));
  el.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => { const k = b.dataset.open; S.open[k] = !S.open[k]; updatePanels(); }));
  el.querySelectorAll('[data-opt]').forEach((b) => (b.onchange = () => {
    const parts = b.dataset.opt.split('.'); let o = S.layers; while (parts.length > 1) o = o[parts.shift()]; o[parts[0]] = b.checked;
    if (b.dataset.opt.startsWith('places.') && b.dataset.opt !== 'places.more') refreshData(); else refresh();
    updatePanels();
  }));
  el.querySelectorAll('[data-blook]').forEach((b) => (b.onclick = () => { B.look = b.dataset.blook; refresh(); updatePanels(); }));
  el.querySelectorAll('[data-bmode]').forEach((b) => (b.onclick = async () => { B.mode = b.dataset.bmode; if (B.mode === 'past') await loadHist(B.year); refresh(); updatePanels(); }));
  if ($('year')) {
    $('year').oninput = (e) => { B.year = YEARS[+e.target.value]; e.target.previousElementSibling.querySelector('strong').textContent = yearText(B.year); };
    $('year').onchange = async () => { setStatus('Loading borders for ' + yearText(B.year) + '…'); await loadHist(B.year); setStatus(''); refresh(); updatePanels(); };
  }
  if ($('shade')) $('shade').onchange = (e) => { T.shade = +e.target.value; refresh(); };
  if ($('exag')) $('exag').onchange = (e) => { T.exag = +e.target.value; refresh(); };
  el.querySelectorAll('[data-unchoose]').forEach((b) => (b.onclick = () => { W.chosen = W.chosen.filter((x) => x !== b.dataset.unchoose); refresh(); updatePanels(); }));
  el.querySelectorAll('[data-unhideriver]').forEach((b) => (b.onclick = () => { W.hidden = W.hidden.filter((x) => x !== b.dataset.unhideriver); refresh(); updatePanels(); }));
  el.querySelectorAll('[data-pop]').forEach((b) => (b.onclick = () => { P.popMin = +b.dataset.pop; P.popOn = true; refreshData(); updatePanels(); }));
  if ($('popMin')) $('popMin').onchange = (e) => { P.popMin = Math.max(0, +e.target.value || 0); P.popOn = true; refreshData(); updatePanels(); };
  el.querySelectorAll('[data-unpick]').forEach((b) => (b.onclick = () => { P.picks = P.picks.filter((x) => x.key !== b.dataset.unpick); refreshData(); updatePanels(); }));
  el.querySelectorAll('[data-unhide]').forEach((b) => (b.onclick = () => { P.hidden = P.hidden.filter((x) => x !== b.dataset.unhide); refreshData(); updatePanels(); }));
  el.querySelectorAll('[data-hide]').forEach((b) => (b.onclick = () => { P.hidden.push(b.dataset.hide); P.picks = P.picks.filter((x) => x.key !== b.dataset.hide); refreshData(); updatePanels(); }));
  const pick = (p) => {
    if (!isPick(p.key)) P.picks.push({ key: p.key, name: p.name, ko: p.ko || null, local: p.local || null, at: p.at, country: p.country || '', region: p.region || '', pop: p.pop || 0, capital: !!p.capital });
    P.hidden = P.hidden.filter((x) => x !== p.key); localQuery = ''; remote = null;
    refreshData(); updatePanels();
    const b = map.getBounds(); if (!b.contains(p.at)) map.flyTo({ center: p.at, zoom: Math.max(map.getZoom(), 5), duration: 1500 });
  };
  el.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => pick(data.places.find((x) => x.key === b.dataset.pick))));
  el.querySelectorAll('[data-rpick]').forEach((b) => (b.onclick = () => pick(remote[+b.dataset.rpick])));
  const ps = $('placeSearch');
  if (ps) ps.oninput = (e) => { localQuery = e.target.value; remote = null; const pos = e.target.selectionStart; updatePanels(); const n = $('placeSearch'); n.focus(); n.setSelectionRange(pos, pos); };
  const doWorld = async () => {
    const q = localQuery.trim(); if (q.length < 2) return;
    const btn = $('worldSearch'); if (btn) btn.textContent = 'Searching…';
    try { remote = await searchWorld(q); } catch (err) { remote = []; setStatus(err.message, 4000); }
    updatePanels();
  };
  if ($('pickForm')) $('pickForm').onsubmit = (e) => { e.preventDefault(); const r = searchLocal(localQuery); if (!r.length) doWorld(); };
  if ($('worldSearch')) $('worldSearch').onclick = doWorld;
  bindIconPicker('lay', (patch) => { Object.assign(P.icon, patch); refreshData(); updatePanels(); });
  bindIconPicker('cap', (patch) => { Object.assign(P.capIcon, patch); refreshData(); updatePanels(); });
}
function updateVisible() {
  if (!data.visibleAll) return;
  let b; try { b = map.getBounds(); } catch { return; }
  const before = data.visible.length;
  data.visible = data.visibleAll.filter((p) => b.contains(p.at));
  const c = document.querySelector('[data-open="places"]'); if (c) c.previousElementSibling.textContent = data.visible.length + ' in view';
  if (S.open.places && before !== data.visible.length && !document.activeElement?.closest?.('#layers')) updatePanels();
}
map.on('moveend', () => { updateVisible(); viewInfo(); });

// ---------- Right panel ----------
function updateRight() {
  $('styles').innerHTML = Object.entries(STYLES).map(([k, st]) => `<button data-style="${k}" class="${S.style === k ? 'on' : ''}"><i style="background:linear-gradient(90deg,${st.swatch[0]} 50%,${st.swatch[1]} 50%);border:1px solid #DDE2DF"></i>${st.name}</button>`).join('');
  $('styles').querySelectorAll('[data-style]').forEach((b) => (b.onclick = () => { S.style = b.dataset.style; updateRight(); refresh(); }));
  $('optGrat').checked = S.grat; $('optLegend').checked = S.legend; $('optSources').checked = S.sources;
  document.querySelectorAll('#lang button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.lang));
  $('title').value = S.title;
}
function viewInfo() { $('viewInfo').textContent = `Zoom ${map.getZoom().toFixed(1)} · centre ${map.getCenter().lat.toFixed(1)}°, ${map.getCenter().lng.toFixed(1)}°`; }
$('optGrat').onchange = (e) => { S.grat = e.target.checked; refresh(); };
$('optLegend').onchange = (e) => { S.legend = e.target.checked; renderOverlay(); };
$('optSources').onchange = (e) => { S.sources = e.target.checked; renderOverlay(); };
document.querySelectorAll('#lang button').forEach((b) => (b.onclick = () => { S.lang = b.dataset.v; updateRight(); refresh(); updatePanels(); renderInspector(); }));
$('title').oninput = (e) => { S.title = e.target.value; renderOverlay(); };
$('vNorth').onclick = () => map.easeTo({ bearing: 0, duration: 800 });
$('vFlat').onclick = () => map.easeTo({ pitch: 0, duration: 800 });
$('vWorld').onclick = () => map.flyTo({ zoom: 1.6, pitch: 0, bearing: 0, duration: 1500 });
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,textarea,select')) return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'z') { const id = undo.pop(); if (id) { S.drawings = S.drawings.filter((d) => d.id !== id); if (sel && sel.id === id) sel = null; refreshData(); renderInspector(); } e.preventDefault(); }
  if (e.key === 'Escape') { setTool('select'); sel = null; refreshData(); renderInspector(); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel && sel.type === 'drawing') { S.drawings = S.drawings.filter((d) => d.id !== sel.id); sel = null; refreshData(); renderInspector(); }
});

// ---------- Export ----------
const downloadsP = (window.claude && typeof window.claude.use === 'function') ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function download(filename, blob) {
  const dl = await Promise.race([downloadsP, new Promise((r) => setTimeout(() => r(null), 800))]);
  if (dl) { try { await dl.save({ filename, data: blob }); return 'Saved.'; } catch (e) { if (e && e.code === 'declined') return 'Download cancelled.'; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'Download started.';
}
function idle() { return new Promise((r) => { if (map.loaded() && map.areTilesLoaded()) setTimeout(r, 200); else map.once('idle', r); }); }
async function exportPng(scale) {
  const before = map.getPixelRatio();
  map.setPixelRatio(scale);
  map.triggerRepaint(); await idle(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const src = map.getCanvas(), k = src.width / src.clientWidth;
  if (k < scale - 0.01) { map.setPixelRatio(before); throw new Error(`this computer's graphics card can only make images up to ${src.width} × ${src.height} pixels. Try a smaller size.`); }
  const out = Object.assign(document.createElement('canvas'), { width: src.width, height: src.height }), ctx = out.getContext('2d');
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, out.width, out.height); ctx.drawImage(src, 0, 0);
  map.setPixelRatio(before);
  ctx.scale(k, k);
  const font = (w, s) => `${w} ${s}px Inter, "Noto Sans KR", sans-serif`;
  const halo = (t, x, y) => { ctx.lineJoin = 'round'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.strokeText(t, x, y); ctx.fillText(t, x, y); };
  ctx.fillStyle = '#14201A'; ctx.font = font(700, 22); ctx.fillText(S.title, 16, 38);
  if (S.legend) {
    const items = legendItems(), w = 180, h = 12 + items.length * 20, x = 12, y = src.clientHeight - 30 - h;
    if (items.length) {
      ctx.fillStyle = 'rgba(255,255,255,.94)'; ctx.strokeStyle = '#E6E9E7'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill(); ctx.stroke();
      items.forEach(([, t], i) => {
        const yy = y + 16 + i * 20, it = legendItems()[i][0];
        ctx.save(); const m = it.match(/#[0-9A-Fa-f]{6}/g) || ['#888888'];
        if (it.includes('<img')) { const ic = t === 'Capital' ? S.layers.places.capIcon : S.layers.places.icon; const im = makeIcon(iconId(ic)); const c2 = document.createElement('canvas'); c2.width = c2.height = 64; c2.getContext('2d').putImageData(im, 0, 0); ctx.drawImage(c2, x + 12, yy - 9, 18, 18); }
        else if (it.includes('gradient')) { const g = ctx.createLinearGradient(x + 10, 0, x + 32, 0); ['#A9C98F', '#E9E0A7', '#BE916A', '#E4E1DC'].forEach((c, j) => g.addColorStop(j / 3, c)); ctx.fillStyle = g; ctx.fillRect(x + 10, yy - 5, 22, 10); }
        else if (it.includes('background')) { ctx.globalAlpha = 0.3; ctx.fillStyle = m[0]; ctx.fillRect(x + 10, yy - 5, 22, 10); }
        else {
          if (it.includes('box-shadow')) { ctx.strokeStyle = STYLES[S.style].band; ctx.globalAlpha = 1; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(x + 10, yy); ctx.lineTo(x + 32, yy); ctx.stroke(); ctx.globalAlpha = 1; }
          ctx.strokeStyle = m[0]; ctx.lineWidth = it.includes('box-shadow') ? 1.2 : 2; if (it.includes('dashed')) ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(x + 10, yy); ctx.lineTo(x + 32, yy); ctx.stroke();
        }
        ctx.restore(); ctx.fillStyle = '#14201A'; ctx.font = font(500, 12); ctx.fillText(t, x + 42, yy + 4);
      });
    }
  }
  if (S.sources) { ctx.font = font(400, 10); ctx.fillStyle = '#55615B'; ctx.textAlign = 'right'; halo(sourcesText(), src.clientWidth - 10, src.clientHeight - 8); }
  return new Promise((r) => out.toBlob(r, 'image/png'));
}
function expInfo() { const c = map.getContainer(), k = +$('expSize').value; $('expInfo').textContent = `A PNG image of what you see, about ${Math.round(c.clientWidth * k).toLocaleString()} × ${Math.round(c.clientHeight * k).toLocaleString()} pixels, with the title, legend and sources line.`; }
$('expSize').onchange = expInfo;
$('btnExport').onclick = () => { $('expMsg').textContent = ''; expInfo(); $('dlgExport').showModal(); };
$('doExport').onclick = async () => {
  $('expMsg').textContent = 'Preparing…';
  if (sel) { sel = null; refreshData(); renderInspector(); }
  if (tool !== 'select') setTool('select');
  try {
    const blob = await exportPng(+$('expSize').value);
    $('expMsg').textContent = await download((S.title || 'map').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') + '.png', blob);
  } catch (e) { $('expMsg').textContent = 'Could not export: ' + e.message; }
};

// ---------- Save and open ----------
const KEY = 'atlasmaker.maps.v2';
function savedMaps() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } }
function storeMaps(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } }
$('btnSave').onclick = () => {
  const c = map.getCenter();
  S.camera = { center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
  const list = savedMaps().filter((m) => m.title !== S.title);
  list.unshift({ title: S.title, saved: new Date().toLocaleString(), state: JSON.parse(JSON.stringify(S)) });
  setStatus(storeMaps(list.slice(0, 30)) ? 'Saved in this browser.' : 'This browser would not save it.', 2500);
};
$('btnMaps').onclick = () => {
  const list = savedMaps();
  $('mapsList').innerHTML = list.length ? list.map((m, i) => `<div class="mapitem"><span>${esc(m.title)}<br><small class="hint">${esc(m.saved)}</small></span><button class="chip" data-open-map="${i}">Open</button><button class="chip danger" data-del-map="${i}">Delete</button></div>`).join('') : '<p class="hint">No saved maps yet.</p>';
  $('mapsList').querySelectorAll('[data-open-map]').forEach((b) => (b.onclick = () => { openState(list[+b.dataset.openMap].state); $('dlgMaps').close(); }));
  $('mapsList').querySelectorAll('[data-del-map]').forEach((b) => (b.onclick = () => { list.splice(+b.dataset.delMap, 1); storeMaps(list); $('btnMaps').onclick(); }));
  if (!$('dlgMaps').open) $('dlgMaps').showModal();
};
async function openState(st) {
  const d = defaultState();
  if (st.lang === 'both') st = { ...st, lang: 'en' };
  S = { ...d, ...st, layers: Object.fromEntries(Object.entries(d.layers).map(([k, v]) => [k, { ...v, ...((st.layers || {})[k] || {}) }])) };
  nextId = Math.max(1, ...S.drawings.map((x) => x.id + 1)); sel = null;
  if (S.layers.borders.mode === 'past') await loadHist(S.layers.borders.year);
  map.jumpTo(S.camera); updateRight(); updatePanels(); renderInspector(); refresh();
}
$('btnNew').onclick = async () => { const d = defaultState(); d.title = 'Untitled map'; d.camera = { center: [127, 37], zoom: 1.6, bearing: 0, pitch: 0 }; d.layers.borders.mode = 'today'; await openState(d); };

// ---------- Start ----------
setTool('select'); updateRight(); renderOverlay();
(async () => {
  try {
    await Promise.all([loadBase(), loadHist(S.layers.borders.year)]);
    map.once('idle', () => setStatus(''));
    refresh(); updatePanels(); viewInfo();
    setTimeout(() => { if ($('status').textContent) setStatus('The map is taking a while. If it stays blank, check your internet connection.'); }, 12000);
  } catch (e) { setStatus('Could not load map data: ' + e.message); }
})();
window.atlas = { map, get state() { return S; } };
