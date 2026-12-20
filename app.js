// Atlas Maker v3.0: a globe you can turn and zoom, built on MapLibre GL JS.
// Base map detail comes from OpenStreetMap vector tiles (OpenFreeMap), terrain from
// AWS Terrain Tiles, and past borders, mountain ranges and the place list from files in data/.
// Drawings and their maths live in js/ (see js/README.md for how the pieces fit together).
import * as maplibregl from './lib/maplibre-gl.mjs';
import { samplePath } from './js/geo/curves.js';
import * as Paths from './js/paths.js';
import { createPathEditor } from './js/pathEditor.js';
import { createHistory } from './js/history.js';
import * as Areas from './js/areas.js';

// ---------- Settings you may want to change ----------
const TILES = 'https://tiles.openfreemap.org/planet';
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const GEOCODER = 'https://nominatim.openstreetmap.org/search';
const LOWZ = 5;
const YEARS = [-3000, -2000, -1500, -1000, -700, -500, -400, -323, -300, -200, -100, -1, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1279, 1300, 1400, 1492, 1500, 1530, 1600, 1650, 1700, 1715, 1783, 1800, 1815, 1878, 1880, 1900, 1914, 1920, 1930, 1938, 1945, 1960, 1994, 2000, 2010];
// Colours offered in every colour picker. A colour you add replaces red, then green, blue and white.
const PALETTE = ['#14201A', '#B3261E', '#15803D', '#1D4ED8', '#FFFFFF'];
const SHAPES = ['circle', 'square', 'triangle', 'star', 'diamond'];
const FILLS = ['#F4D9C6', '#E3E8C8', '#EAD7E6', '#F3E7B8', '#D5EAD8', '#F0D4D4', '#E2D9EE', '#E8E0D0', '#F6E2C8', '#DDE6C0'];
const FONT = { r: ['Noto Sans Regular'], b: ['Noto Sans Bold'], i: ['Noto Sans Italic'] };
const STYLES = {
  textbook: { name: 'Textbook', land: '#F3F0E6', water: '#C9DFEC', river: '#4F8BC0', border: '#8A6E5E', ink: '#14201A', wood: '#BFD9A2', grass: '#E6EDCF', ice: '#FFFFFF', sand: '#EAD596', road: '#C8553D', rail: '#6B6B6B', mtn: '#8B6B4A', sea: '#3F6E95', band: '#D9C4E0', histAlpha: 0.75, swatch: ['#C9DFEC', '#F3F0E6'] },
  bw: { name: 'Black and white', land: '#FFFFFF', water: '#E6E6E6', river: '#7D7D7D', border: '#333333', ink: '#111111', wood: '#E6E6E6', grass: '#F6F6F6', ice: '#FFFFFF', sand: '#EFEFEF', road: '#555555', rail: '#777777', mtn: '#555555', sea: '#555555', band: '#D2D2D2', histAlpha: 0.35, swatch: ['#E6E6E6', '#FFFFFF'] },
  outline: { name: 'Blank outline', land: '#FFFFFF', water: '#FFFFFF', river: '#666666', border: '#222222', ink: '#111111', wood: '#FFFFFF', grass: '#FFFFFF', ice: '#FFFFFF', sand: '#FFFFFF', road: '#888888', rail: '#999999', mtn: '#666666', sea: '#666666', band: '#DDDDDD', histAlpha: 0, swatch: ['#FFFFFF', '#FFFFFF'], coast: true }
};

// ---------- State ----------
const defaultState = () => ({
  v: 4, title: 'My Map', lang: 'en', style: 'textbook', grat: false, legend: true, sources: true,
  camera: { center: [60, 25], zoom: 1.7, bearing: 0, pitch: 0 },
  palette: [...PALETTE], palMem: 0,
  layers: {
    borders: { on: true, mode: 'today', year: 1815, countries: true, names: true, provinces: false, provNames: false, fill: false,
      line: { color: null, style: 'band', width: 0.9, band: null }, provLine: { color: null, style: 'dashed', width: 0.8 } },
    water: { on: false, seaFloor: false, rivers: true, riverNames: true, small: false, seaNames: true, hidden: [], onlyChosen: false, chosen: [], line: { color: null, style: 'solid', width: 1.1 } },
    terrain: { on: false, shade: 0.35, colors: false, three: false, exag: 1.5 },
    cover: { on: false, wood: true, ice: true, sand: true },
    mountains: { on: false, areas: true, names: true, peaks: false, hidden: [], onlyChosen: false, chosen: [] },
    roads: { on: false, motorways: true, main: false, rail: false, line: { color: null, style: 'solid', width: 1.4 } },
    places: {
      on: false, popOn: false, popMin: 1000000, capOn: true, majorOn: false, more: false, picks: [], hidden: [],
      groups: [{ id: 'g1', name: 'My places', icon: { shape: 'circle', color: '#B3261E', filled: true, size: 7 }, bold: true, italic: false }], addTo: 'g1',
      icon: { shape: 'circle', color: '#14201A', filled: true, size: 6 },
      capIcon: { shape: 'star', color: '#14201A', filled: true, size: 8 },
      majIcon: { shape: 'square', color: '#14201A', filled: true, size: 6 }
    }
  },
  open: { borders: true },
  labels: {},   // 'group:name' -> {text,size,bold,italic,hidden}
  icons: {},    // place key -> {shape,color,filled,size}
  areas: {},    // area key ('c:KOR', 'p:KR-11', 'h:Joseon') -> {fill, opacity, line, c}  (see js/areas.js)
  drawings: []  // pins, texts and paths (lines and shapes, see js/paths.js)
});
let S = defaultState();
let tool = 'select', sel = null, selMore = [], snapAt = null, localQuery = '', remote = null, goList = null, nextId = 1, areaLevel = 'c';
const data = { places: [], hist: null, histYear: null, visible: [], mtns: [] };
const EMPTY = { type: 'FeatureCollection', features: [] };
let editor = null, history = null; // set up once the map exists
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtPop = (n) => (n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n));
const yearText = (y) => (y < 0 ? -y + ' BC' : String(y));
// Letters without accents, so "Urumqi" finds "Ürümqi" and "Sao Paulo" finds "São Paulo"
const fold = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/ø/g, 'o').replace(/Ø/g, 'O').replace(/ł/g, 'l').replace(/ß/g, 'ss').replace(/[ʻʼ’']/g, '');
function setStatus(t, ms) { $('status').textContent = t; if (ms) setTimeout(() => { if ($('status').textContent === t) $('status').textContent = ''; }, ms); }
function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }

// ---------- Language ----------
// 'Local' uses the name as written where the place is (OpenStreetMap's own 'name').
// Seas, mountain ranges and past countries have no single local language, so they stay in English then.
function nameExpr(intl) {
  const en = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']];
  const ko = ['coalesce', ['get', 'name:ko'], ['get', 'name']];
  if (S.lang === 'ko') return ko;
  if (S.lang === 'local') return intl ? en : ['coalesce', ['get', 'name'], en];
  return en;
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
function shapeSvg(shape, color, filled, px = 20) {
  const ctx = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }).getContext('2d');
  shapePath(ctx, shape, 20, 12); ctx.lineWidth = 3;
  if (filled) { ctx.fillStyle = color; ctx.fill(); if (color === '#FFFFFF') { ctx.strokeStyle = '#14201A'; ctx.stroke(); } }
  else { ctx.strokeStyle = color === '#FFFFFF' ? '#14201A' : color; ctx.stroke(); }
  return `<img src="${ctx.canvas.toDataURL()}" width="${px}" height="${px}" alt="">`;
}
// A small picture of a line style: colour, style (band, solid, dashed, dotted), width, arrows, bend
function lineSvg(v, W = 24, H = 14, curve = false) {
  const sw = Math.max(1, Math.min(W > 40 ? 6 : 3, v.width * (W > 40 ? 1.4 : 1.2))), y = H / 2;
  const d = curve ? `M3 ${H - 3} Q ${W / 2} ${H / 2 - H * 0.9 * (v.bend ?? 0.3) * 2} ${W - 3} ${H - 3}` : `M3 ${y} L${W - 3} ${y}`;
  const dash = v.style === 'dashed' ? `stroke-dasharray="${sw * 3} ${sw * 2}"` : v.style === 'dotted' ? `stroke-dasharray="0.01 ${sw * 2.2}" stroke-linecap="round"` : '';
  const band = v.style === 'band' ? `<path d="${d}" stroke="${v.band || STYLES[S.style].band}" stroke-width="${sw * 3 + 4}" fill="none" stroke-linecap="round"/>` : '';
  const c = v.color === '#FFFFFF' ? '#FFFFFF" style="filter:drop-shadow(0 0 1px #000)' : v.color;
  const head = (x, dir) => `<path d="M${x} ${y} l${-dir * (4 + sw)} ${-(3 + sw)} l0 ${2 * (3 + sw)}z" fill="${c}"/>`;
  const heads = !curve && v.head ? (v.head === 'end' || v.head === 'both' ? head(W - 1, 1) : '') + (v.head === 'start' || v.head === 'both' ? head(1, -1) : '') : '';
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${band}<path d="${d}" stroke="${c}" stroke-width="${sw}" fill="none" ${dash}/>${heads}</svg>`;
}

// ---------- Data ----------
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' (' + r.status + ')'); return r.json(); }
async function loadBase() {
  const [p, m] = await Promise.all([getJSON('data/places.json'), getJSON('data/mountain_labels.json')]);
  // Korean names in the list are often official forms (서울특별시, 부산광역시); atlases use the short form
  const shortKo = (k) => (k ? k.replace(/(특별자치시|특별시|광역시|직할시)$/, '').replace(/^(.{2,})시$/, '$1') : k);
  // Same for Chinese and Japanese city names (東京都, 臺北市)
  const shortCJK = (k) => (k && /[\u3040-\u30ff\u4e00-\u9fff]/.test(k) ? k.replace(/^(.{2,})[市都府]$/, '$1') : k);
  data.places = p.rows.map((r) => ({ name: r[0], ko: shortKo(r[1]), local: shortKo(shortCJK(r[10] || '')) || r[0], at: [r[2], r[3]], pop: r[4], rank: r[5], capital: r[6] === 1, country: r[7], region: r[8], key: r[0] + '|' + r[7] }));
  data.mtns = m.features.map((f) => ({ name: f.properties.name, ko: f.properties.name_ko, rank: f.properties.rank })).sort((a, b) => a.rank - b.rank);
}
async function loadHist(year) {
  if (data.histYear === year) return;
  const topo = await getJSON(`data/borders/${year}.json`);
  const fc = topojson.feature(topo, topo.objects[Object.keys(topo.objects)[0]]);
  const labels = [];
  for (const f of fc.features) {
    const p = f.properties; if (!p.NAME) continue;
    p.color = FILLS[hash(p.SUBJECTO || p.NAME) % FILLS.length]; p.k = 'h:' + p.NAME;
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
// A place shows if it is in one of your groups, or matches a ticked filter.
// Its icon comes from (first match): your own icon for it, its group, Capitals, Major Cities, by population.
const isMajor = (p) => p.rank <= 2;
function placeReasons(p) {
  const L = S.layers.places, r = [];
  if (L.capOn && p.capital) r.push('capital');
  if (L.majorOn && isMajor(p)) r.push('major city');
  if (L.popOn && p.pop >= L.popMin) r.push('over ' + fmtPop(L.popMin));
  return r;
}
const pickOf = (key) => S.layers.places.picks.find((x) => x.key === key);
const isPick = (key) => !!pickOf(key);
const groupOf = (pk) => { const G = S.layers.places.groups; return G.find((g) => g.id === pk.group) || G[0]; };
function placeShown(p) { const L = S.layers.places; return !L.hidden.includes(p.key) && (isPick(p.key) || placeReasons(p).length > 0); }
function baseIcon(p) {
  const L = S.layers.places, pk = pickOf(p.key);
  if (pk) return groupOf(pk).icon;
  if (L.capOn && p.capital) return L.capIcon;
  if (L.majorOn && isMajor(p)) return L.majIcon;
  return L.icon;
}
function iconFor(p) { const o = S.icons[p.key] || {}, b = baseIcon(p); return { shape: o.shape || b.shape, color: o.color || b.color, filled: o.filled ?? b.filled, size: o.size || b.size }; }
function placeFeatures() {
  const L = S.layers.places, out = [], selKeys = new Set(selItems().filter((s) => s.type === 'place').map((s) => s.key));
  const list = data.places.filter((p) => !isPick(p.key) && placeShown(p));
  const picks = L.picks.filter((p) => !L.hidden.includes(p.key)).map((pk) => data.places.find((p) => p.key === pk.key) || pk);
  for (const p of [...picks, ...list]) {
    const ic = iconFor(p), lab = S.labels['p:' + p.key] || {}, pk = pickOf(p.key), g = pk && groupOf(pk);
    const bold = lab.bold ?? (g ? g.bold : p.capital), italic = lab.italic ?? (g ? g.italic : false);
    out.push({ type: 'Feature', properties: {
      key: p.key, name: p.local || p.name, 'name:en': p.name, 'name:ko': p.ko || null, txt: lab.text || null,
      icon: iconId(ic), isz: ic.size / 12, ts: lab.size || (p.capital || pk ? 14 : 12.5), tf: bold ? (italic ? 'bi' : 'b') : italic ? 'i' : 'r',
      sort: pk ? -1e12 : -(p.pop || 0), pick: pk ? 1 : 0, sel: selKeys.has(p.key) ? 1 : 0
    }, geometry: { type: 'Point', coordinates: p.at } });
  }
  data.visibleAll = [...picks, ...list];
  return { type: 'FeatureCollection', features: out };
}
// OpenStreetMap's own town labels skip any town already shown from your list, whatever the spelling
// (Natural Earth says "Ürümqi", OpenStreetMap says "Urumqi").
function morePlacesFilter() {
  const names = new Set();
  if (S.layers.places.on) for (const p of data.visibleAll || []) for (const n of [p.name, fold(p.name), p.local, p.ko]) if (n) names.add(n);
  const list = [...names];
  const cls = ['in', ['get', 'class'], ['literal', ['city', 'town', 'village']]];
  if (!list.length) return cls;
  return ['all', cls, ['!', ['in', ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name'], ''], ['literal', list]]], ['!', ['in', ['coalesce', ['get', 'name'], ''], ['literal', list]]]];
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

// ---------- Selection (Ctrl+click adds things of the same kind) ----------
function selItems() { return sel ? [sel, ...selMore] : []; }
function drawingOf(s) { return s && s.type === 'drawing' ? S.drawings.find((x) => x.id === s.id) : null; }
// Kinds that can be selected together: unlabelled pins; labelled pins with labelled places; texts; lines; shapes; areas
function kindOf(s) {
  if (!s) return null;
  if (s.type === 'place') return 'labelled';
  if (s.type === 'area') return 'area';
  const d = drawingOf(s); if (!d) return null;
  if (d.type === 'pin') return d.text ? 'labelled' : 'pin';
  if (d.type === 'path') return d.closed ? 'shape' : 'line';
  return d.type;
}
const KIND_NAME = { labelled: 'labelled places and pins', pin: 'pins without labels', text: 'texts', line: 'lines', shape: 'shapes', area: 'countries, provinces or past countries' };
const sameItem = (a, b) => a.type === b.type && (a.type === 'drawing' ? a.id === b.id : a.key === b.key);
const selectedPath = () => { const d = !selMore.length && drawingOf(sel); return d && d.type === 'path' ? d : null; };

// ---------- Drawings ----------
// Paths are stored as points and handles (js/paths.js) and turned into map lines here, on every redraw.
function bearing(p, q) { const k = Math.cos(((p[1] + q[1]) / 2) * Math.PI / 180); return (Math.atan2((q[0] - p[0]) * k, q[1] - p[1]) * 180) / Math.PI; }
function drawingFeatures() {
  const lines = [], fills = [], points = [], selIds = new Set(selItems().filter((s) => s.type === 'drawing').map((s) => s.id));
  for (const d of S.drawings) {
    const props = { id: d.id, color: d.color, width: d.width, dash: d.dash, sel: selIds.has(d.id) ? 1 : 0 };
    if (d.type === 'path') {
      const c = samplePath(d).coords, n = c.length;
      if (n < 2) continue;
      if (d.closed && d.fill) fills.push({ type: 'Feature', properties: { ...props, fc: d.fill.color, fo: d.fill.opacity }, geometry: { type: 'Polygon', coordinates: [c] } });
      if (!d.closed || d.width > 0) lines.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: c } });
      const hs = 0.55 + d.width * 0.12;
      if (!d.closed && (d.head === 'end' || d.head === 'both')) points.push({ type: 'Feature', properties: { ...props, kind: 'head', rot: bearing(c[n - 2], c[n - 1]), hs }, geometry: { type: 'Point', coordinates: c[n - 1] } });
      if (!d.closed && (d.head === 'start' || d.head === 'both')) points.push({ type: 'Feature', properties: { ...props, kind: 'head', rot: bearing(c[1], c[0]), hs }, geometry: { type: 'Point', coordinates: c[0] } });
    } else if (d.type === 'pin') {
      const bold = d.bold ?? true;
      points.push({ type: 'Feature', properties: { ...props, kind: 'pin', icon: iconId({ shape: d.shape || 'circle', color: d.color, filled: d.filled ?? true }), isz: (d.isize || 7) / 12, txt: d.text || '', ts: d.size || 13, tf: bold ? (d.italic ? 'bi' : 'b') : d.italic ? 'i' : 'r' }, geometry: { type: 'Point', coordinates: d.a } });
    } else if (d.type === 'text') {
      points.push({ type: 'Feature', properties: { ...props, kind: 'text', txt: d.text || 'Text', ts: d.size || 16, tf: d.bold ? (d.italic ? 'bi' : 'b') : d.italic ? 'i' : 'r' }, geometry: { type: 'Point', coordinates: d.a } });
    }
  }
  if (snapAt) points.push({ type: 'Feature', properties: { kind: 'snap' }, geometry: { type: 'Point', coordinates: snapAt } });
  const fc = (f) => ({ type: 'FeatureCollection', features: f });
  return { lines: fc(lines), fills: fc(fills), points: fc(points) };
}

// ---------- Line styles for map layers ----------
// width is the line's width at zoom 6; it gets thinner zoomed out and thicker zoomed in
const zw = (w) => ['interpolate', ['linear'], ['zoom'], 1, w * 0.55, 6, w, 10, w * 1.55];
const dashOf = (style) => (style === 'dashed' ? [6, 3] : style === 'dotted' ? [0.1, 3.5] : null);
function styledLine(add, id, base, cfg, color, extra = {}) {
  const d = dashOf(cfg.style);
  add({ id, type: 'line', ...base, layout: { 'line-join': 'round', 'line-cap': cfg.style === 'dotted' ? 'round' : 'butt' }, paint: { 'line-color': color, 'line-width': extra.width || zw(cfg.style === 'dotted' ? cfg.width * 1.5 : cfg.width), ...(d ? { 'line-dasharray': d } : {}), ...(extra.paint || {}) } });
}
// The soft band under country borders: opaque and drawn under the hill shading, so the relief
// still shows through it and overlapping pieces of line don't make darker spots.
function borderBand(add, color, id, base) {
  add({ id: id + '-band', type: 'line', ...base, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 2.5, 6, 6, 10, 10] } });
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
    mtnLabels: { type: 'geojson', data: 'data/mountain_labels.json' },
    mtnAreas: { type: 'geojson', data: 'data/mountain_areas.json' },
    riversLow: { type: 'geojson', data: 'data/rivers_low.json' },
    land: { type: 'geojson', data: 'data/land.json' },
    lakesLow: { type: 'geojson', data: 'data/lakes_low.json' },
    // The sea for zoomed-out views, cut into 10° squares: one huge "world minus land" shape
    // was drawn with a stray strip across South America on the globe.
    oceanLow: { type: 'geojson', data: 'data/ocean_tiles.json' },
    grat: { type: 'geojson', data: graticule() }
  };
  const dr = drawingFeatures(), ed = editor ? editor.features() : { pts: EMPTY, lines: EMPTY };
  sources.drawLines = { type: 'geojson', data: dr.lines };
  sources.drawFills = { type: 'geojson', data: dr.fills };
  sources.drawPoints = { type: 'geojson', data: dr.points };
  sources.editPts = { type: 'geojson', data: ed.pts };
  sources.editLines = { type: 'geojson', data: ed.lines };
  // Countries and provinces as shapes (js/areas.js), for selecting and restyling them
  sources.areaC = { type: 'geojson', data: Areas.countriesFC() };
  sources.areaP = { type: 'geojson', data: Areas.provincesFC() };
  sources.areaG = { type: 'geojson', data: groupShapes() };
  if (L.terrain.on && L.terrain.three) sources.dem3d = { type: 'raster-dem', tiles: [DEM], tileSize: 256, maxzoom: 14, encoding: 'terrarium' };
  const B = L.borders;
  const past = B.on && B.mode === 'past' && data.hist;
  if (past) { sources.hist = { type: 'geojson', data: data.hist }; sources.histLabels = { type: 'geojson', data: data.histLabels }; }
  const bColor = B.line.color || st.border;
  const today = { source: 'omt', 'source-layer': 'boundary' };

  // Below zoom 5 the sea comes from Natural Earth (the tile set's world-scale ocean is unreliable);
  // from zoom 5 it comes from the detailed OpenStreetMap water.
  add({ id: 'bg', type: 'background', paint: { 'background-color': st.land } });
  const W = L.water;
  const water = () => {
    const op = W.on && W.seaFloor ? 0.82 : 1;
    add({ id: 'ocean-low', type: 'fill', source: 'oceanLow', maxzoom: LOWZ, paint: { 'fill-color': st.water, 'fill-opacity': op, 'fill-antialias': false } });
    add({ id: 'lakes-low', type: 'fill', source: 'lakesLow', maxzoom: LOWZ, paint: { 'fill-color': st.water, 'fill-opacity': op } });
    add({ id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', minzoom: LOWZ, filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': st.water, 'fill-opacity': op } });
    if (st.coast) { add({ id: 'coast-low', type: 'line', source: 'land', maxzoom: LOWZ, paint: { 'line-color': '#333', 'line-width': 0.7 } }); add({ id: 'coast', type: 'line', source: 'omt', 'source-layer': 'water', minzoom: LOWZ, paint: { 'line-color': '#333', 'line-width': 0.7 } }); }
  };
  if (L.terrain.on && L.terrain.colors) add({ id: 'relief', type: 'color-relief', source: 'dem', paint: { 'color-relief-opacity': 0.85, 'color-relief-color': ['interpolate', ['linear'], ['elevation'], -100, 'rgba(0,0,0,0)', 0, '#A9C98F', 200, '#CAD99B', 500, '#E9E0A7', 1000, '#DDBE8A', 2000, '#BE916A', 3000, '#9F7D69', 4500, '#E4E1DC', 6000, '#FFFFFF'] } });
  if (L.cover.on) {
    const cls = [L.cover.wood && 'wood', L.cover.wood && 'forest', L.cover.ice && 'ice', L.cover.ice && 'glacier', L.cover.sand && 'sand'].filter(Boolean);
    if (cls.length) add({ id: 'cover', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', cls]], paint: { 'fill-color': ['match', ['get', 'class'], ['wood', 'forest'], st.wood, ['ice', 'glacier'], st.ice, st.sand], 'fill-opacity': S.style === 'outline' ? 0 : 1 } });
  }
  if (W.on && W.seaFloor) water(); // sea drawn under the shading, so the sea floor shows
  if (B.on && B.countries && B.line.style === 'band') {
    const band = B.line.band || st.band;
    if (B.mode === 'today') borderBand(add, band, 'borders', { ...today, filter: LAND2 });
    else if (past) borderBand(add, band, 'hist-line', { source: 'hist' });
  }
  if (L.terrain.on && L.terrain.shade > 0) add({ id: 'shade', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': L.terrain.shade, 'hillshade-shadow-color': '#4A4237', 'hillshade-highlight-color': '#FFFFFF', 'hillshade-accent-color': '#5A5045' } });
  const relief = L.terrain.on && L.terrain.colors ? 0.5 : 1, AG = Areas.styleExprs(S.areas, 'g');
  const AH = Areas.styleExprs(S.areas, 'h', B.fill ? { color: ['coalesce', ['get', 'color'], 'rgba(0,0,0,0)'], opacity: st.histAlpha * relief } : null);
  if (past) {
    if (B.fill || AH.filledKeys.length) add({ id: 'hist-fill', type: 'fill', source: 'hist', ...(B.fill ? {} : { filter: ['in', ['get', 'k'], ['literal', AH.filledKeys]] }), paint: { 'fill-color': AH.fillColor, 'fill-opacity': AH.fillOpacity } });
    if (B.countries) styledLine(add, 'hist-line', { source: 'hist' }, B.line, bColor);
    if (AG.filledKeys.length) add({ id: 'area-fill-g', type: 'fill', source: 'areaG', filter: ['in', ['get', 'k'], ['literal', AG.filledKeys]], paint: { 'fill-color': AG.fillColor, 'fill-opacity': AG.fillOpacity } });
  }
  // Your colours for countries and provinces today: under the sea, so coasts stay crisp
  const AC = Areas.styleExprs(S.areas, 'c'), AP = Areas.styleExprs(S.areas, 'p');
  if (B.mode === 'today') {
    if (AC.filledKeys.length) add({ id: 'area-fill-c', type: 'fill', source: 'areaC', filter: ['in', ['get', 'k'], ['literal', AC.filledKeys]], paint: { 'fill-color': AC.fillColor, 'fill-opacity': AC.fillOpacity } });
    if (AG.filledKeys.length) add({ id: 'area-fill-g', type: 'fill', source: 'areaG', filter: ['in', ['get', 'k'], ['literal', AG.filledKeys]], paint: { 'fill-color': AG.fillColor, 'fill-opacity': AG.fillOpacity } });
    if (AP.filledKeys.length) add({ id: 'area-fill-p', type: 'fill', source: 'areaP', filter: ['in', ['get', 'k'], ['literal', AP.filledKeys]], paint: { 'fill-color': AP.fillColor, 'fill-opacity': AP.fillOpacity } });
  }
  const M = L.mountains;
  const mtnFilter = ['all', notHidden([...M.hidden, ...lab('m', 12, 'i').hidden]), M.onlyChosen ? ['in', ['coalesce', ['get', 'name'], ''], ['literal', M.chosen]] : true];
  if (M.on && M.areas) add({ id: 'mtn-area', type: 'fill', source: 'mtnAreas', filter: mtnFilter, paint: { 'fill-color': st.mtn, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 2, 0.12, 7, 0.05] } });
  // Normally the sea goes above the shading and past borders, so the sea is flat and old coastlines disappear
  if (!(W.on && W.seaFloor)) water();
  const rl = lab('r', 11.5, 'i');
  const riverFilter = ['all', notHidden([...W.hidden, ...rl.hidden]), W.onlyChosen ? ['in', ['coalesce', ['get', 'name'], ''], ['literal', W.chosen]] : true];
  const rColor = W.line.color || st.river, rk = W.line.width / 1.1;
  if (W.on && W.rivers) {
    styledLine(add, 'rivers-low', { source: 'riversLow', maxzoom: 5, filter: ['all', riverFilter, ['<=', ['get', 'rank'], 7]] }, W.line, rColor, { width: ['interpolate', ['linear'], ['zoom'], 1, 0.5 * rk, 5, 1.2 * rk] });
    const cls = W.small ? ['river', 'canal', 'stream'] : ['river', 'canal'];
    styledLine(add, 'rivers', { source: 'omt', 'source-layer': 'waterway', minzoom: 5, filter: ['all', ['in', ['get', 'class'], ['literal', cls]], ['!=', ['get', 'brunnel'], 'tunnel'], riverFilter] }, W.line, rColor,
      { width: ['interpolate', ['linear'], ['zoom'], 5, ['match', ['get', 'class'], 'river', 1.1 * rk, 0.5 * rk], 10, ['match', ['get', 'class'], 'river', 2.2 * rk, 0.9 * rk], 14, ['match', ['get', 'class'], 'river', 4 * rk, 1.5 * rk]] });
  }
  if (L.roads.on) {
    const R = L.roads, cls = [R.motorways && 'motorway', R.motorways && 'trunk', R.main && 'primary', R.main && 'secondary'].filter(Boolean), k = R.line.width / 1.4;
    if (cls.length) styledLine(add, 'roads', { source: 'omt', 'source-layer': 'transportation', filter: ['all', ['in', ['get', 'class'], ['literal', cls]], ['!=', ['get', 'ramp'], 1]] }, R.line, R.line.color || st.road,
      { width: ['interpolate', ['linear'], ['zoom'], 4, ['match', ['get', 'class'], ['motorway', 'trunk'], 0.8 * k, 0.4 * k], 10, ['match', ['get', 'class'], ['motorway', 'trunk'], 2.4 * k, 1.2 * k], 14, ['match', ['get', 'class'], ['motorway', 'trunk'], 5 * k, 3 * k]] });
    if (R.rail) add({ id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['all', ['==', ['get', 'class'], 'rail'], ['!', ['has', 'service']]], paint: { 'line-color': st.rail, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 12, 1.6], 'line-dasharray': [4, 2] } });
  }
  if (B.on && B.mode === 'today') {
    if (B.provinces) styledLine(add, 'provinces', { ...today, filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]] }, B.provLine, B.provLine.color || st.border, { paint: { 'line-opacity': B.provLine.color ? 1 : 0.7 } });
    if (B.countries) {
      styledLine(add, 'borders', { ...today, filter: LAND2 }, B.line, bColor);
      add({ id: 'borders-disputed', type: 'line', ...today, filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1], ['==', ['get', 'disputed'], 1]], paint: { 'line-color': bColor, 'line-width': zw(B.line.width), 'line-dasharray': [2, 2] } });
    }
  }
  // Your outlines for countries, provinces and past countries, above the ordinary borders
  const areaLines = (A, source, prefix) => { for (const l of A.lines) add({ id: `area-line-${prefix}-${l.style}`, type: 'line', source, filter: ['in', ['get', 'k'], ['literal', l.keys]], layout: { 'line-join': 'round', 'line-cap': l.style === 'dotted' ? 'round' : 'butt' }, paint: { 'line-color': l.color, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, ['*', l.width, 0.55], 6, l.width, 10, ['*', l.width, 1.55]], ...(dashOf(l.style) ? { 'line-dasharray': dashOf(l.style) } : {}) } }); };
  if (B.mode === 'today') { areaLines(AC, 'areaC', 'c'); areaLines(AP, 'areaP', 'p'); } else if (past) areaLines(AH, 'hist', 'h');
  if (B.mode === 'today' || past) areaLines(AG, 'areaG', 'g');
  const selKeys = (k) => ['in', ['get', 'k'], ['literal', selItems().filter((x) => x.type === 'area' && x.key.startsWith(k)).map((x) => x.key)]];
  const selPaint = { 'line-color': '#15803D', 'line-width': 3, 'line-opacity': 0.8 };
  if (B.mode === 'today') { add({ id: 'area-sel-c', type: 'line', source: 'areaC', filter: selKeys('c:'), paint: selPaint }); add({ id: 'area-sel-p', type: 'line', source: 'areaP', filter: selKeys('p:'), paint: selPaint }); }
  else if (past) add({ id: 'area-sel-h', type: 'line', source: 'hist', filter: selKeys('h:'), paint: selPaint });
  add({ id: 'area-sel-g', type: 'line', source: 'areaG', filter: selKeys('g:'), paint: selPaint });
  if (S.grat) add({ id: 'grat', type: 'line', source: 'grat', paint: { 'line-color': '#7A8A93', 'line-opacity': 0.45, 'line-width': ['case', ['==', ['get', 'eq'], true], 1.1, 0.6] } });

  // Labels
  const halo = { 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.6 };
  let seaLayer = null;
  if (W.on && W.seaNames) {
    const l = lab('s', ['match', ['get', 'class'], 'ocean', 15, 12.5], 'i', true);
    seaLayer = ({ id: 'sea-names', type: 'symbol', source: 'omt', 'source-layer': 'water_name', filter: ['all', ['in', ['get', 'class'], ['literal', ['ocean', 'sea', 'bay', 'strait', 'lake']]], notHidden(l.hidden)], layout: { 'text-field': l.text, 'text-font': l.font, 'text-size': l.size, 'text-letter-spacing': 0.08, 'text-max-width': 8 }, paint: { 'text-color': ['match', ['get', 'class'], 'lake', st.river, st.sea], ...halo } });
  }
  if (W.on && W.rivers && W.riverNames) {
    add({ id: 'river-names', type: 'symbol', source: 'omt', 'source-layer': 'waterway', minzoom: 5, filter: ['all', ['==', ['get', 'class'], 'river'], riverFilter], layout: { 'text-field': rl.text, 'text-font': rl.font, 'text-size': rl.size, 'symbol-placement': 'line', 'text-letter-spacing': 0.05, 'symbol-spacing': 400 }, paint: { 'text-color': rColor, ...halo } });
    add({ id: 'river-names-low', type: 'symbol', source: 'riversLow', maxzoom: 5, filter: ['all', riverFilter, ['<=', ['get', 'rank'], 4]], layout: { 'text-field': rl.text, 'text-font': rl.font, 'text-size': rl.size, 'symbol-placement': 'line', 'symbol-spacing': 500 }, paint: { 'text-color': rColor, ...halo } });
  }
  if (M.on && M.names) {
    const l = lab('m', 12, 'i');
    add({ id: 'mtn-names', type: 'symbol', source: 'mtnLabels', filter: mtnFilter, layout: { 'text-field': ['case', ['==', S.lang, 'ko'], ['coalesce', ['get', 'name_ko'], ['get', 'name']], ['get', 'name']], 'text-font': l.font, 'text-size': l.size, 'text-letter-spacing': 0.12, 'text-transform': 'uppercase', 'symbol-sort-key': ['get', 'rank'], 'text-max-width': 9 }, paint: { 'text-color': st.mtn, ...halo } });
    // Custom texts for mountain labels
    const custom = Object.entries(S.labels).filter(([k, v]) => k.startsWith('m:') && v.text);
    if (custom.length) layers[layers.length - 1].layout['text-field'] = ['match', ['get', 'name'], ...custom.flatMap(([k, v]) => [k.slice(2), v.text]), layers[layers.length - 1].layout['text-field']];
  }
  if (M.on && M.peaks) add({ id: 'peaks', type: 'symbol', source: 'omt', 'source-layer': 'mountain_peak', filter: ['==', ['get', 'class'], 'peak'], layout: { 'text-field': ['case', ['has', 'ele'], ['format', nameExpr(), {}, '\n', {}, ['concat', ['to-string', ['get', 'ele']], ' m'], { 'font-scale': 0.8 }], nameExpr()], 'text-font': ['literal', FONT.r], 'text-size': 11, 'text-offset': [0, 0.6], 'text-anchor': 'top', 'icon-image': iconId({ shape: 'triangle', color: st.mtn, filled: true }), 'icon-size': 0.4, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': st.mtn, ...halo } });
  if (B.on) {
    if (past && B.countries && B.names) {
      const l = lab('c', ['interpolate', ['linear'], ['zoom'], 1, 10, 6, 15], 'r', true);
      add({ id: 'hist-names', type: 'symbol', source: 'histLabels', filter: notHidden(l.hidden), layout: { 'text-field': l.text, 'text-font': l.font, 'text-size': 12, 'text-transform': 'uppercase', 'text-letter-spacing': 0.12, 'text-max-width': 8, 'symbol-sort-key': ['-', 0, ['get', 'area']] }, paint: { 'text-color': '#6B4A3A', ...halo } });
      if (Object.keys(S.labels).some((k) => k.startsWith('c:') && S.labels[k].size)) layers[layers.length - 1].layout['text-size'] = l.size;
    } else if (B.mode === 'today') {
      if (B.countries && B.names) {
        const l = lab('c', 12.5, 'r');
        add({ id: 'country-names', type: 'symbol', source: 'omt', 'source-layer': 'place', filter: ['all', ['==', ['get', 'class'], 'country'], notHidden(l.hidden)], layout: { 'text-field': l.text, 'text-font': l.font, 'text-size': l.size, 'text-transform': 'uppercase', 'text-letter-spacing': 0.12, 'text-max-width': 8, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': '#6B4A3A', ...halo } });
      }
      if (B.provinces && B.provNames) add({ id: 'province-names', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 3, filter: ['==', ['get', 'class'], 'state'], layout: { 'text-field': nameExpr(), 'text-font': ['literal', FONT.i], 'text-size': 11, 'text-max-width': 8 }, paint: { 'text-color': '#8A7468', ...halo } });
    }
  }
  if (L.places.on && L.places.more) add({ id: 'more-places', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 5, filter: morePlacesFilter(), layout: { 'text-field': nameExpr(), 'text-font': ['literal', FONT.r], 'text-size': ['match', ['get', 'class'], 'city', 12, 'town', 11, 10], 'symbol-sort-key': ['get', 'rank'], 'icon-image': iconId({ shape: 'circle', color: '#5B6660', filled: true }), 'icon-size': 0.28, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.5 }, paint: { 'text-color': '#45504A' } });
  if (L.places.on) {
    add({ id: 'sel-places', type: 'circle', source: 'places', filter: ['==', ['get', 'sel'], 1], paint: { 'circle-radius': 12, 'circle-color': 'rgba(21,128,61,0.15)', 'circle-stroke-color': '#15803D', 'circle-stroke-width': 2 } });
    const text = ['coalesce', ['get', 'txt'], nameExpr()];
    const base = { 'text-field': text, 'text-font': fontExpr(), 'text-size': ['get', 'ts'], 'icon-image': ['get', 'icon'], 'icon-size': ['get', 'isz'], 'icon-allow-overlap': true, 'text-variable-anchor': ['left', 'right', 'top', 'bottom', 'top-left', 'bottom-left'], 'text-radial-offset': 0.65, 'text-justify': 'auto', 'symbol-sort-key': ['get', 'sort'] };
    add({ id: 'places', type: 'symbol', source: 'places', filter: ['==', ['get', 'pick'], 0], layout: { ...base, 'text-optional': true }, paint: { 'text-color': st.ink } });
    if (seaLayer) { add(seaLayer); seaLayer = null; }
    add({ id: 'places-picked', type: 'symbol', source: 'places', filter: ['==', ['get', 'pick'], 1], layout: { ...base, 'text-allow-overlap': true }, paint: { 'text-color': st.ink } });
  }
  if (seaLayer) add(seaLayer);
  // Drawings on top
  add({ id: 'draw-fill', type: 'fill', source: 'drawFills', paint: { 'fill-color': ['get', 'fc'], 'fill-opacity': ['get', 'fo'] } });
  add({ id: 'draw-fill-sel', type: 'line', source: 'drawFills', filter: ['==', ['get', 'sel'], 1], paint: { 'line-color': '#15803D', 'line-width': 6, 'line-opacity': 0.25 } });
  for (const [dash, arr] of [['solid', null], ['dashed', [3, 2]], ['dotted', [0.1, 2]]]) {
    add({ id: 'draw-' + dash, type: 'line', source: 'drawLines', filter: ['==', ['get', 'dash'], dash], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], ...(arr ? { 'line-dasharray': arr } : {}) } });
  }
  add({ id: 'draw-sel', type: 'line', source: 'drawLines', filter: ['==', ['get', 'sel'], 1], paint: { 'line-color': '#15803D', 'line-width': ['+', ['get', 'width'], 6], 'line-opacity': 0.25 } });
  add({ id: 'draw-sel-pt', type: 'circle', source: 'drawPoints', filter: ['all', ['==', ['get', 'sel'], 1], ['in', ['get', 'kind'], ['literal', ['pin', 'text']]]], paint: { 'circle-radius': 13, 'circle-color': 'rgba(21,128,61,0.15)', 'circle-stroke-color': '#15803D', 'circle-stroke-width': 2 } });
  add({ id: 'draw-heads', type: 'symbol', source: 'drawPoints', filter: ['==', ['get', 'kind'], 'head'], layout: { 'icon-image': 'arrowhead', 'icon-size': ['get', 'hs'], 'icon-rotate': ['get', 'rot'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-color': ['get', 'color'] } });
  add({ id: 'draw-pins', type: 'symbol', source: 'drawPoints', filter: ['==', ['get', 'kind'], 'pin'], layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['get', 'isz'], 'icon-allow-overlap': true, 'text-field': ['get', 'txt'], 'text-font': fontExpr(), 'text-size': ['get', 'ts'], 'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-allow-overlap': true }, paint: { 'text-color': ['get', 'color'] } });
  add({ id: 'draw-text', type: 'symbol', source: 'drawPoints', filter: ['==', ['get', 'kind'], 'text'], layout: { 'text-field': ['get', 'txt'], 'text-font': fontExpr(), 'text-size': ['get', 'ts'], 'text-allow-overlap': true, 'text-ignore-placement': true, 'text-max-width': 14 }, paint: { 'text-color': ['get', 'color'] } });
  // Points and handles of the path being drawn or edited (js/pathEditor.js)
  add({ id: 'edit-preview', type: 'line', source: 'editLines', filter: ['==', ['get', 'kind'], 'preview'], paint: { 'line-color': '#15803D', 'line-width': 1.6, 'line-dasharray': [2, 2] } });
  add({ id: 'edit-bars', type: 'line', source: 'editLines', filter: ['==', ['get', 'kind'], 'bar'], paint: { 'line-color': '#15803D', 'line-width': 1.2 } });
  add({ id: 'edit-handles', type: 'circle', source: 'editPts', filter: ['==', ['get', 'kind'], 'h'], paint: { 'circle-radius': 4.5, 'circle-color': '#15803D', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
  add({ id: 'edit-first', type: 'circle', source: 'editPts', filter: ['==', ['get', 'first'], 1], paint: { 'circle-radius': 10, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#15803D', 'circle-stroke-width': 1.5 } });
  add({ id: 'edit-anchors', type: 'circle', source: 'editPts', filter: ['==', ['get', 'kind'], 'a'], paint: { 'circle-radius': ['case', ['==', ['get', 'sel'], 1], 6.5, 5], 'circle-color': ['case', ['==', ['get', 'sel'], 1], '#15803D', '#FFFFFF'], 'circle-stroke-color': '#15803D', 'circle-stroke-width': ['case', ['==', ['get', 'corner'], 1], 3.5, 2] } });
  add({ id: 'draw-snap', type: 'circle', source: 'drawPoints', filter: ['==', ['get', 'kind'], 'snap'], paint: { 'circle-radius': 11, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#15803D', 'circle-stroke-width': 2.5 } });

  const style = { version: 8, glyphs: GLYPHS, projection: { type: 'globe' }, sources, layers };
  if (L.terrain.on && L.terrain.three) style.terrain = { source: 'dem3d', exaggeration: L.terrain.exag };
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
map.once('load', () => {
  document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  const c = document.querySelector('.maplibregl-ctrl-compass');
  if (c) { c.title = 'Compass: the red tip points north. Click to face north again; drag to turn or tilt.'; c.setAttribute('aria-label', c.title); }
});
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
function refresh() { clearTimeout(styleTimer); styleTimer = setTimeout(() => { map.setStyle(buildStyle(), { diff: true }); afterChange(); }, 30); history && history.touch(); }
// Joined areas as single shapes, for the map mode being shown
function groupShapes() { return Areas.groupsFC(S.areas, S.layers.borders.mode === 'past', data.hist && data.hist.features, data.histYear); }
const setData = (id, d) => { const s = map.getSource(id); if (s) s.setData(d); };
// Only the drawings and the editing overlay (fast enough for every mouse move)
function refreshDrawings() {
  const dr = drawingFeatures(), ed = editor ? editor.features() : { pts: EMPTY, lines: EMPTY };
  setData('drawLines', dr.lines); setData('drawFills', dr.fills); setData('drawPoints', dr.points);
  setData('editPts', ed.pts); setData('editLines', ed.lines);
  history && history.touch();
}
function refreshData() {
  refreshDrawings();
  setData('places', placeFeatures()); setData('areaC', Areas.countriesFC()); setData('areaP', Areas.provincesFC()); setData('areaG', groupShapes());
  const selKeys = (k) => ['in', ['get', 'k'], ['literal', selItems().filter((x) => x.type === 'area' && x.key.startsWith(k)).map((x) => x.key)]];
  for (const k of ['c', 'p', 'h', 'g']) if (map.getLayer('area-sel-' + k)) map.setFilter('area-sel-' + k, selKeys(k + ':'));
  if (map.getLayer('more-places')) map.setFilter('more-places', morePlacesFilter());
  afterChange();
}
function afterChange() { renderOverlay(); updateVisible(); }

// ---------- Title, legend, sources line ----------
// Each legend item: { label, kind: line | swatch | grad | icon, ... }
function legendItems() {
  const st = STYLES[S.style], L = S.layers, B = L.borders, out = [];
  if (B.on && B.countries) out.push({ kind: 'line', v: { ...B.line, color: B.line.color || st.border, band: B.line.band || st.band }, label: B.mode === 'past' ? 'Border, ' + yearText(B.year) : 'Country border' });
  if (B.on && B.mode === 'today' && B.provinces) out.push({ kind: 'line', v: { ...B.provLine, color: B.provLine.color || st.border }, label: 'Province or state border' });
  if (L.water.on && L.water.rivers) out.push({ kind: 'line', v: { ...L.water.line, color: L.water.line.color || st.river }, label: 'River' });
  if (L.roads.on && (L.roads.motorways || L.roads.main)) out.push({ kind: 'line', v: { ...L.roads.line, color: L.roads.line.color || st.road }, label: 'Highway' });
  if (L.roads.on && L.roads.rail) out.push({ kind: 'line', v: { color: st.rail, style: 'dashed', width: 1.4 }, label: 'Railway' });
  if (L.mountains.on && L.mountains.areas) out.push({ kind: 'swatch', color: st.mtn, alpha: 0.3, label: 'Mountain range' });
  if (L.terrain.on && L.terrain.colors) out.push({ kind: 'grad', label: 'Low to high ground' });
  const P = L.places;
  if (P.on) {
    for (const g of P.groups) if (P.picks.some((pk) => groupOf(pk) === g && !P.hidden.includes(pk.key))) out.push({ kind: 'icon', ic: g.icon, label: g.name || 'Places' });
    if (P.capOn) out.push({ kind: 'icon', ic: P.capIcon, label: 'Capital' });
    if (P.majorOn) out.push({ kind: 'icon', ic: P.majIcon, label: 'Major city' });
    if (P.popOn) out.push({ kind: 'icon', ic: P.icon, label: 'City over ' + fmtPop(P.popMin) });
  }
  return out;
}
function legendHtml(it) {
  if (it.kind === 'line') return lineSvg(it.v, 26, 12);
  if (it.kind === 'swatch') return `<i class="legendswatch" style="background:${it.color};opacity:${it.alpha}"></i>`;
  if (it.kind === 'grad') return `<i class="legendswatch" style="background:linear-gradient(90deg,#A9C98F,#E9E0A7,#BE916A,#E4E1DC)"></i>`;
  return shapeSvg(it.ic.shape, it.ic.color, it.ic.filled, 16);
}
function sourcesText() {
  const L = S.layers, parts = ['Map data © OpenStreetMap contributors, OpenMapTiles, Natural Earth'];
  if (L.borders.on && L.borders.mode === 'past') parts.push('borders ' + yearText(L.borders.year) + ' from historical-basemaps (approximate)');
  if (L.terrain.on) parts.push('terrain: AWS Terrain Tiles');
  return parts.join('; ') + '.';
}
function renderOverlay() {
  $('mapTitle').textContent = S.title;
  $('legend').innerHTML = S.legend ? legendItems().map((it) => `<div>${legendHtml(it)}<span>${esc(it.label)}</span></div>`).join('') : '';
  $('credits').textContent = S.sources ? sourcesText() : '';
}

// ---------- Pop-up editors for lines and icons ----------
const pop = Object.assign(document.createElement('div'), { className: 'pop', id: 'pop', hidden: true });
pop.setAttribute('role', 'dialog');
document.body.append(pop);
let popCtx = null;
function closePop() { pop.hidden = true; popCtx = null; }
function addColour(c) {
  c = c.toUpperCase(); if (S.palette.includes(c)) return c;
  S.palette[1 + (S.palMem % 4)] = c; S.palMem++; return c;
}
function swatchesHtml(cur, at = 'pc', extra = []) {
  const custom = /^#[0-9a-f]{6}$/i.test(cur || '') && !S.palette.includes(cur.toUpperCase()) ? cur : '#7E22CE';
  return `<div class="iconrow">${[...S.palette, ...extra.filter((c) => !S.palette.includes(c))].map((c) => `<button class="swatch ${(cur || '').toUpperCase() === c ? 'on' : ''}" data-${at}="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}
    <label class="addc" title="Add your own colour. It replaces red, then green, blue and white.">+<input type="color" data-${at}custom value="${custom}" aria-label="Add your own colour"></label></div>`;
}
const HEADS = ['start', 'end', 'both', 'none'];
const HEAD_NAME = { start: 'Arrow at the start', end: 'Arrow at the end', both: 'Arrows at both ends', none: 'No arrow' };
const STYLE_NAME = { band: 'Line with soft band', solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' };
// ctx: { kind: 'line'|'icon', title, get(), set(patch, final), styles, min, max, bend, arrows }
function openPop(anchor, ctx) { popCtx = ctx; ctx.rect = anchor.getBoundingClientRect(); renderPop(); }
function renderPop() {
  const c = popCtx, v = c.get();
  let h = `<div class="pophead"><b>${esc(c.title)}</b><button class="x" data-px aria-label="Close">×</button></div>`;
  if (c.kind === 'line') {
    h += `<div class="plbl">Colour</div>${swatchesHtml(v.color)}
      <div class="plbl">Style</div><div class="iconrow">${c.styles.map((s) => `<button class="iconbtn wide ${v.style === s ? 'on' : ''}" data-ps="${s}" title="${STYLE_NAME[s]}" aria-label="${STYLE_NAME[s]}">${lineSvg({ ...v, style: s, head: null, width: 1.6 }, 40, 14)}</button>`).join('')}</div>
      <div class="plbl">Width</div><div class="numslider"><input type="range" data-pn="width" min="${c.min}" max="${c.max}" step="0.1" value="${v.width}"><input type="number" data-pn="width" min="${c.min}" max="${c.max}" step="0.1" value="${v.width}" aria-label="Width"></div>`;
    if (c.band && v.style === 'band') h += `<div class="plbl">Band colour (the soft line behind the border)</div>${swatchesHtml(v.band, 'pb', [STYLES[S.style].band])}`;
    if (c.bend) h += `<div class="plbl">Bend</div><div class="numslider"><input type="range" data-pn="bend" min="-80" max="80" step="1" value="${Math.round(v.bend * 100)}"><input type="number" data-pn="bend" min="-80" max="80" step="1" value="${Math.round(v.bend * 100)}" aria-label="Bend"></div>`;
    if (c.arrows) h += `<div class="plbl">Arrows (click to change)</div><button class="chip arrowbtn" data-ph title="Cycles: start, end, both, none">${lineSvg({ ...v, style: 'solid', width: 2 }, 52, 16)}<span>${HEAD_NAME[v.head || 'none']}</span></button>`;
    h += `<div class="pprev">${lineSvg(v, 220, 34, !!c.bend)}</div>`;
  } else if (c.kind === 'fill') {
    h += `<div class="plbl">Fill colour</div>${swatchesHtml(v.color)}
      <div class="plbl">Opacity (%)</div><div class="numslider"><input type="range" data-pn="opacity" min="0" max="100" step="5" value="${Math.round(v.opacity * 100)}"><input type="number" data-pn="opacity" min="0" max="100" step="5" value="${Math.round(v.opacity * 100)}" aria-label="Opacity"></div>
      <div class="pprev"><i class="fillprev" style="background:${esc(v.color)};opacity:${v.opacity}"></i></div>`;
  } else {
    h += `<div class="plbl">Shape</div><div class="iconrow">${SHAPES.map((s) => `<button class="iconbtn ${v.shape === s ? 'on' : ''}" data-pshape="${s}" aria-label="${s}">${shapeSvg(s, v.color, v.filled)}</button>`).join('')}</div>
      ${c.noFill ? '' : `<div class="plbl">Fill</div><div class="row"><button class="chip ${v.filled ? 'on' : ''}" data-pfill="1">Filled</button><button class="chip ${!v.filled ? 'on' : ''}" data-pfill="0">Outline</button></div>`}
      <div class="plbl">Colour</div>${swatchesHtml(v.color)}
      <div class="plbl">Size</div><div class="numslider"><input type="range" data-pn="size" min="2" max="16" step="1" value="${v.size}"><input type="number" data-pn="size" min="2" max="16" step="1" value="${v.size}" aria-label="Size"></div>`;
    if (c.text) h += `<div class="plbl">Label text</div><div class="row"><button class="chip ${v.bold ? 'on' : ''}" data-pbold><b>B</b> Bold</button><button class="chip ${v.italic ? 'on' : ''}" data-pitalic><i>I</i> Italic</button></div>`;
    h += `<div class="pprev">${shapeSvg(v.shape, v.color, v.filled, Math.round(14 + v.size * 2))}</div>`;
  }
  pop.innerHTML = h; pop.hidden = false;
  const r = c.rect, w = pop.offsetWidth, ph = pop.offsetHeight;
  let x = r.right + 8; if (x + w > innerWidth - 8) x = Math.max(8, r.left - w - 8);
  pop.style.left = x + 'px'; pop.style.top = Math.max(8, Math.min(r.top - 8, innerHeight - ph - 8)) + 'px';
  const commit = (patch) => { c.set(patch, true); renderPop(); };
  pop.querySelector('[data-px]').onclick = closePop;
  pop.querySelectorAll('[data-pc]').forEach((b) => (b.onclick = () => commit({ color: b.dataset.pc })));
  pop.querySelector('[data-pccustom]').onchange = (e) => commit({ color: addColour(e.target.value) });
  pop.querySelectorAll('[data-pb]').forEach((b) => (b.onclick = () => commit({ band: b.dataset.pb })));
  const pbc = pop.querySelector('[data-pbcustom]'); if (pbc) pbc.onchange = (e) => commit({ band: addColour(e.target.value) });
  pop.querySelectorAll('[data-ps]').forEach((b) => (b.onclick = () => commit({ style: b.dataset.ps })));
  pop.querySelectorAll('[data-pshape]').forEach((b) => (b.onclick = () => commit({ shape: b.dataset.pshape })));
  pop.querySelectorAll('[data-pfill]').forEach((b) => (b.onclick = () => commit({ filled: b.dataset.pfill === '1' })));
  const hb = pop.querySelector('[data-ph]'); if (hb) hb.onclick = () => commit({ head: HEADS[(HEADS.indexOf(v.head || 'none') + 1) % 4] });
  const bb = pop.querySelector('[data-pbold]'); if (bb) bb.onclick = () => commit({ bold: !v.bold });
  const ib = pop.querySelector('[data-pitalic]'); if (ib) ib.onclick = () => commit({ italic: !v.italic });
  pop.querySelectorAll('[data-pn]').forEach((inp) => {
    const pct = f0 => f0 === 'bend' || f0 === 'opacity';
    const f = inp.dataset.pn, val = () => { const n = +inp.value; return pct(f) ? n / 100 : n; };
    inp.oninput = () => {
      if (inp.value === '' || !isFinite(+inp.value)) return;
      pop.querySelectorAll(`[data-pn="${f}"]`).forEach((o) => { if (o !== inp) o.value = inp.value; });
      c.set({ [f]: val() }, false);
      const pv = pop.querySelector('.pprev'), nv = c.get();
      pv.innerHTML = c.kind === 'line' ? lineSvg(nv, 220, 34, !!c.bend) : c.kind === 'fill' ? `<i class="fillprev" style="background:${esc(nv.color)};opacity:${nv.opacity}"></i>` : shapeSvg(nv.shape, nv.color, nv.filled, Math.round(14 + nv.size * 2));
    };
    inp.onchange = () => { if (isFinite(+inp.value) && inp.value !== '') c.set({ [f]: Math.min(+inp.max * (pct(f) ? 0.01 : 1), Math.max(+inp.min * (pct(f) ? 0.01 : 1), val())) }, true); };
  });
}
document.addEventListener('pointerdown', (e) => { if (popCtx && !e.target.closest('#pop') && !e.target.closest('[data-lp],[data-ip],[data-dlp],[data-dip],[data-dfp]')) closePop(); }, true);
// Targets for the layer panel's buttons
const LINE_TARGETS = {
  borders: () => ({ cfg: S.layers.borders.line, fb: () => STYLES[S.style].border, title: 'Country borders', styles: ['band', 'solid', 'dashed', 'dotted'], min: 0.2, max: 4, band: true }),
  prov: () => ({ cfg: S.layers.borders.provLine, fb: () => STYLES[S.style].border, title: 'Province and state borders', styles: ['solid', 'dashed', 'dotted'], min: 0.2, max: 4 }),
  rivers: () => ({ cfg: S.layers.water.line, fb: () => STYLES[S.style].river, title: 'Rivers', styles: ['solid', 'dashed', 'dotted'], min: 0.3, max: 5 }),
  roads: () => ({ cfg: S.layers.roads.line, fb: () => STYLES[S.style].road, title: 'Highways and roads', styles: ['solid', 'dashed', 'dotted'], min: 0.3, max: 5 })
};
function lineTarget(key) {
  const t = LINE_TARGETS[key]();
  return { kind: 'line', title: t.title, styles: t.styles, min: t.min, max: t.max, band: t.band,
    get: () => ({ ...t.cfg, color: t.cfg.color || t.fb(), band: t.cfg.band || STYLES[S.style].band }),
    set: (patch, final) => { Object.assign(t.cfg, patch); refresh(); if (final) updatePanels(); } };
}
function iconObj(key) { const P = S.layers.places; if (key.startsWith('g:')) return P.groups.find((g) => g.id === key.slice(2)); return { pop: P.icon, cap: P.capIcon, maj: P.majIcon }[key]; }
function iconTarget(key) {
  const P = S.layers.places, grp = key.startsWith('g:') ? iconObj(key) : null, ic = grp ? grp.icon : iconObj(key);
  const title = grp ? (grp.name || 'Group') + ': icon and text' : { pop: 'by population: icon', cap: 'Capitals: icon', maj: 'Major Cities: icon' }[key];
  return { kind: 'icon', title, text: !!grp,
    get: () => ({ ...ic, ...(grp ? { bold: grp.bold, italic: grp.italic } : {}) }),
    set: (patch, final) => { const { bold, italic, ...rest } = patch; Object.assign(ic, rest); if (grp && bold !== undefined) grp.bold = bold; if (grp && italic !== undefined) grp.italic = italic; P.on = true; refreshData(); if (final) updatePanels(); } };
}

// ---------- Tools ----------
const TOOLS = [['select', 'Select'], ['pin', 'Pin'], ['text', 'Text'], ['line', 'Line'], ['shape', 'Shape'], ['area', 'Countries']];
// Styles for the next line and the next shape
const draft = {
  line: { color: '#B3261E', dash: 'solid', head: 'end', width: 3 },
  shape: { color: '#15803D', dash: 'solid', head: 'none', width: 2, fill: { color: '#15803D', opacity: 0.25 } }
};
const HINTS = {
  select: 'Drag to turn the globe, scroll to zoom, click to select. Ctrl+click to select several of the same kind.',
  pin: 'Click on the map to place a pin.', text: 'Click on the map to place a text.',
  line: 'Click to add points; drag while clicking to bend. Double-click or Enter to finish. Space+drag moves the globe.',
  shape: 'Click to add points; click the first point (or double-click) to close the shape. Space+drag moves the globe.',
  area: 'Click a country (or a province) to colour it. Ctrl+click to pick several.'
};
const undoIcon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>';
const redoIcon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/></svg>';
function setTool(t) {
  if (editor && editor.drawing) editor.finish();
  tool = t; snapAt = null;
  if (editor) editor.node = -1;
  $('tools').innerHTML = TOOLS.map(([k, n]) => `<button data-tool="${k}" class="${tool === k ? 'on' : ''}">${n}</button>`).join('')
    + `<span class="tsep"></span><button class="ib" id="tUndo" title="Undo (Ctrl+Z)" aria-label="Undo">${undoIcon}</button><button class="ib" id="tRedo" title="Redo (Ctrl+Y)" aria-label="Redo">${redoIcon}</button>`
    + `<span class="hint" style="margin-left:auto;align-self:center">${HINTS[tool]}</span>`;
  $('tools').querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  $('tUndo').onclick = () => history && history.undo();
  $('tRedo').onclick = () => history && history.redo();
  $('mapwrap').classList.toggle('drawing', tool !== 'select');
  if (map.getSource('drawPoints')) refreshData();
  if (tool === 'area') Areas.loadCountries().then(() => refreshData()).catch((e) => setStatus('Could not load country shapes: ' + e.message, 5000));
  renderInspector();
}
function addDrawing(d) { d.id = nextId++; S.drawings.push(d); select({ type: 'drawing', id: d.id }); refreshData(); return d; }
// Snapping: a line point jumps to the centre of a labelled place's icon (or a labelled pin)
// when the mouse is on the icon or within SNAP_PX pixels of its edge. Distances come from the
// places' own coordinates, so labels never pull.
const SNAP_PX = 4;
const iconRadius = (size) => (11.5 * size) / 12 + 1; // icons are drawn at size/12 of a 64px image at 2x
function snapPoint(e) {
  if (e.originalEvent && e.originalEvent.altKey) return null;
  const cands = [];
  if (S.layers.places.on) for (const p of data.visibleAll || []) cands.push([p.at, () => iconFor(p).size]);
  for (const d of S.drawings) if (d.type === 'pin' && d.text) cands.push([d.a, () => d.isize || 7]);
  const same = (a, b) => { const x = Math.abs(a - b) % 360; return Math.min(x, 360 - x) < 0.01; };
  let best = null, bestD = Infinity;
  for (const [c, size] of cands) {
    const q = map.project(c), d = Math.hypot(q.x - e.point.x, q.y - e.point.y);
    if (d > 40 || d >= bestD || d > iconRadius(size()) + SNAP_PX) continue;
    const back = map.unproject(q); // skip places on the far side of the globe
    if (same(back.lng, c[0]) && Math.abs(back.lat - c[1]) < 0.01) { bestD = d; best = c; }
  }
  return best ? [+best[0].toFixed(5), +best[1].toFixed(5)] : null;
}
let snapFrame = 0;
map.on('mousemove', (e) => {
  if (tool !== 'line' && tool !== 'shape') return;
  cancelAnimationFrame(snapFrame);
  snapFrame = requestAnimationFrame(() => { const s = snapPoint(e); if (String(s) !== String(snapAt)) { snapAt = s; refreshDrawings(); } });
});

// The path editor (js/pathEditor.js) handles mouse presses for drawing and for dragging points
editor = createPathEditor({
  map,
  tool: () => tool,
  selectedPath,
  snap: snapPoint,
  createPath: (ll, closed) => addDrawing(Paths.newPath(ll, draft[closed ? 'shape' : 'line'], closed)),
  removePath: (path) => { S.drawings = S.drawings.filter((x) => x !== path); if (sel && drawingOf(sel) === undefined) { sel = null; selMore = []; } },
  changed: (path, live) => { refreshDrawings(); if (!live) renderInspector(); },
  finished: (path) => { setTool('select'); if (path) select({ type: 'drawing', id: path.id }); else { sel = null; refreshData(); renderInspector(); } },
  selectNode: () => renderInspector()
});
history = createHistory({
  getState: () => S,
  restore: async (st) => {
    if (editor) editor.cancel();
    const { open, camera } = S;
    S = { ...st, open, camera };
    nextId = Math.max(nextId, ...S.drawings.map((x) => x.id + 1));
    const keep = (x) => (x.type === 'drawing' ? !!drawingOf(x) : true);
    if (sel && !keep(sel)) sel = null; selMore = selMore.filter(keep);
    if (S.layers.borders.mode === 'past') await loadHist(S.layers.borders.year);
    await Promise.all(Areas.neededProvinceFiles(S.areas).map(Areas.loadProvinces));
    updateRight(); updatePanels(); renderInspector(); map.setStyle(buildStyle(), { diff: true }); afterChange();
  }
});

const CLICKABLE = ['draw-text', 'draw-pins', 'draw-solid', 'draw-dashed', 'draw-dotted', 'draw-heads', 'draw-fill', 'places-picked', 'places', 'hist-names', 'country-names', 'sea-names', 'river-names', 'river-names-low', 'mtn-names', 'rivers', 'rivers-low', 'mtn-area'];
map.on('click', async (e) => {
  if (editor.consumeClick()) return;
  let ll = [+e.lngLat.lng.toFixed(5), +e.lngLat.lat.toFixed(5)];
  const multi = e.originalEvent && (e.originalEvent.ctrlKey || e.originalEvent.metaKey);
  if (tool === 'pin') { addDrawing({ type: 'pin', a: ll, color: '#14201A', text: '', shape: 'circle', filled: true, isize: 7 }); return setTool('select'); }
  if (tool === 'text') { addDrawing({ type: 'text', a: ll, color: '#14201A', text: 'Text', size: 16 }); return setTool('select'); }
  if (tool === 'line' || tool === 'shape') return;
  if (tool === 'area') {
    const past = S.layers.borders.mode === 'past';
    if (past && !data.hist) await loadHist(S.layers.borders.year);
    let a = null;
    try { a = await Areas.areaAt(past ? 'h' : areaLevel, ll, data.hist && data.hist.features); } catch (err) { setStatus('Could not load the shapes: ' + err.message, 5000); return; }
    if (!a) { if (!multi) { sel = null; selMore = []; refreshData(); renderInspector(); } return; }
    const gk = Areas.groupOf(S.areas, a.key);
    const s = gk ? { type: 'area', key: gk, name: S.areas[gk].n } : { type: 'area', key: a.key, name: a.name, ko: a.ko || null, c: a.c || Areas.countryCodeOf(a.key), country: a.country || null };
    if (multi && sel && sel.type === 'area') {
      if (sameItem(s, sel)) sel = selMore.shift() || null;
      else if (selMore.some((x) => sameItem(x, s))) selMore = selMore.filter((x) => !sameItem(x, s));
      else selMore.push(s);
      refreshData(); renderInspector(); return;
    }
    return select(s);
  }
  const layers = CLICKABLE.filter((id) => map.getLayer(id));
  const box = [[e.point.x - 5, e.point.y - 5], [e.point.x + 5, e.point.y + 5]];
  const f = map.queryRenderedFeatures(box, { layers })[0];
  if (!f) { if (!multi) { sel = null; selMore = []; editor.node = -1; refreshData(); renderInspector(); } return; }
  const id = f.layer.id, p = f.properties;
  let s;
  if (id.startsWith('draw-')) s = { type: 'drawing', id: p.id };
  else if (id.startsWith('places')) s = { type: 'place', key: p.key };
  else if (id === 'rivers' || id === 'rivers-low' || id.startsWith('river-names')) s = { type: 'river', name: p.name || '', label: p['name:en'] || p.name_en || p.name || '' };
  else {
    const group = { 'hist-names': 'c', 'country-names': 'c', 'sea-names': 's', 'mtn-names': 'm', 'mtn-area': 'm' }[id];
    s = { type: 'label', key: group + ':' + (p.name || ''), shown: p['name:en'] || p.name_en || p.name || '' };
  }
  if (multi && sel) {
    const k = kindOf(s);
    if (!k || k !== kindOf(sel)) { setStatus(`Ctrl+click adds only things of the same kind (${KIND_NAME[kindOf(sel)] || 'this kind cannot be grouped'}).`, 3500); return; }
    if (sameItem(s, sel)) { sel = selMore.shift() || null; }
    else if (selMore.some((x) => sameItem(x, s))) selMore = selMore.filter((x) => !sameItem(x, s));
    else selMore.push(s);
    refreshData(); renderInspector(); return;
  }
  if (!(sel && sameItem(s, sel))) editor.node = -1;
  select(s);
});
function select(s) { sel = s; selMore = []; refreshData(); renderInspector(); }

// ---------- Inspector (right panel) ----------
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
const lineBtn = (attr, v, title, curve) => `<button class="ib" ${attr} title="${esc(title)}" aria-label="${esc(title)}">${lineSvg(v, 24, 14, curve)}</button>`;
const iconBtn = (attr, ic, title) => `<button class="ib" ${attr} title="${esc(title)}" aria-label="${esc(title)}">${shapeSvg(ic.shape, ic.color, ic.filled, 18)}</button>`;
// Line editor for one or more drawn lines or shape outlines (and for the next one to draw)
function drawLineTarget(list, title, arrows = true) {
  const isDraft = list[0] === draft.line || list[0] === draft.shape;
  return { kind: 'line', title, styles: ['solid', 'dashed', 'dotted'], min: arrows ? 1 : 0, max: 12, arrows,
    get: () => { const d = list[0]; return { color: d.color, style: d.dash, width: d.width, head: d.head || 'none' }; },
    set: (patch, final) => { for (const d of list) { for (const [k, v] of Object.entries(patch)) d[k === 'style' ? 'dash' : k] = v; } if (!isDraft) refreshData(); if (final) renderInspector(); } };
}
// Fill editor for shapes (and the next shape)
function drawFillTarget(list, title) {
  const isDraft = list[0] === draft.shape;
  return { kind: 'fill', title,
    get: () => ({ ...list[0].fill }),
    set: (patch, final) => { for (const d of list) d.fill = { ...d.fill, ...patch }; if (!isDraft) refreshData(); if (final) renderInspector(); } };
}
// Fill and outline editors for countries, provinces and past countries
const AREA_DEFAULT = { fill: '#F2C14E', opacity: 0.6 };
// Several areas styled together become one joined area ('g:' key): one fill, one outside outline
let nextGroup = 1;
function joinAreas(items) {
  if (items.length < 2) return items;
  const members = Areas.membersOf(S.areas, items), base = { ...(S.areas[items[0].key] || {}) };
  for (const it of items) delete S.areas[it.key];
  for (const m of members) delete S.areas[m.key];
  while (S.areas['g:' + nextGroup]) nextGroup++;
  const key = 'g:' + nextGroup++, n = members.map((m) => m.n).filter(Boolean).slice(0, 4).join(' + ') + (members.length > 4 ? ` + ${members.length - 4} more` : '');
  delete base.members; delete base.c;
  S.areas[key] = { ...base, n, members };
  sel = { type: 'area', key, name: n }; selMore = [];
  return [sel];
}
function splitArea(key) {
  const g = S.areas[key]; if (!g) return;
  delete S.areas[key];
  for (const m of g.members) S.areas[m.key] = { c: m.c, n: m.n, ...(g.fill ? { fill: g.fill, opacity: g.opacity } : {}), ...(g.line ? { line: { ...g.line } } : {}) };
  sel = null; selMore = [];
}
function areaFillTarget(items, title) {
  let joined = false; const J = () => { if (!joined) { items = joinAreas(items); joined = true; } return items; };
  const cur = () => S.areas[items[0].key] || {};
  return { kind: 'fill', title,
    get: () => ({ color: cur().fill || AREA_DEFAULT.fill, opacity: cur().opacity ?? AREA_DEFAULT.opacity }),
    set: (patch, final) => {
      for (const it of J()) { const a = S.areas[it.key] = { ...(S.areas[it.key] || {}), c: it.c || undefined, n: it.name }; a.fill = patch.color || a.fill || AREA_DEFAULT.fill; if (patch.opacity !== undefined) a.opacity = patch.opacity; else a.opacity ??= AREA_DEFAULT.opacity; }
      refresh(); if (final) renderInspector();
    } };
}
function areaLineTarget(items, title) {
  let joined = false; const J = () => { if (!joined) { items = joinAreas(items); joined = true; } return items; };
  const cur = () => (S.areas[items[0].key] || {}).line || { color: '#B3261E', style: 'solid', width: 2 };
  return { kind: 'line', title, styles: ['solid', 'dashed', 'dotted'], min: 0.3, max: 8,
    get: () => ({ ...cur() }),
    set: (patch, final) => { for (const it of J()) { const a = S.areas[it.key] = { ...(S.areas[it.key] || {}), c: it.c || undefined, n: it.name }; a.line = { ...cur(), ...(a.line || {}), ...patch }; } refresh(); if (final) renderInspector(); } };
}
const fillBtn = (attr, f, title) => `<button class="ib" ${attr} title="${esc(title)}" aria-label="${esc(title)}"><i class="fillprev small" style="background:${esc(f.color)};opacity:${Math.max(0.15, f.opacity)}"></i></button>`;
const PATH_HELP = 'Drag a point or a handle to reshape it. Click the line to add a point. Double-click a point to make it a sharp corner or smooth again. Alt+drag a handle to bend one side only. Delete removes the selected point.';
function placeIconTarget(items, title) {
  // items: drawings (pins) and place keys
  const first = items[0];
  const getIc = (it) => (it.d ? { shape: it.d.shape || 'circle', color: it.d.color, filled: it.d.filled ?? true, size: it.d.isize || 7 } : iconFor(it.p));
  return { kind: 'icon', title,
    get: () => getIc(first),
    set: (patch, final) => {
      for (const it of items) {
        if (it.d) { if (patch.shape) it.d.shape = patch.shape; if (patch.color) it.d.color = patch.color; if (patch.filled !== undefined) it.d.filled = patch.filled; if (patch.size) it.d.isize = patch.size; }
        else S.icons[it.p.key] = { ...getIc(it), ...(S.icons[it.p.key] || {}), ...patch };
      }
      refreshData(); if (final) renderInspector();
    } };
}
const findPlace = (key) => data.places.find((x) => x.key === key) || S.layers.places.picks.find((x) => x.key === key);
function renderInspector() {
  const box = $('inspector');
  let html = '<h2>Selected</h2>';
  // While drawing a line or shape: the style for the next one
  if (tool === 'line' || tool === 'shape') {
    const sh = tool === 'shape', dft = draft[tool], d = editor && editor.drawing;
    box.innerHTML = html + `<div class="row"><b style="flex:1">${sh ? 'New shape' : 'New line'}</b>${lineBtn('data-dlp="draft"', { color: dft.color, style: dft.dash, width: dft.width, head: sh ? null : dft.head }, sh ? 'Outline for the next shape' : 'Style for the next line')}${sh ? fillBtn('data-dfp="draft"', dft.fill, 'Fill for the next shape') : ''}</div>
      <p class="hint">${HINTS[tool]} Hold Alt to stop points snapping to places.</p>
      ${d ? `<div class="row"><button class="chip on" id="dFinish">Finish ${sh ? 'shape' : 'line'} (${d.nodes.length} point${d.nodes.length === 1 ? '' : 's'})</button></div>` : ''}`;
    box.querySelector('[data-dlp]').onclick = (e) => openPop(e.currentTarget, drawLineTarget([dft], sh ? 'Next shape: outline' : 'Next line', !sh));
    const fb = box.querySelector('[data-dfp]'); if (fb) fb.onclick = (e) => openPop(e.currentTarget, drawFillTarget([dft], 'Next shape: fill'));
    if ($('dFinish')) $('dFinish').onclick = () => editor.finish();
    return;
  }
  if (tool === 'area') {
    const past = S.layers.borders.mode === 'past';
    html += past ? `<p class="hint">Click a past country to colour it or change its outline. The style stays with that name in every year.</p>`
      : areaLevelHtml();
    if (!selItems().length) {
      box.innerHTML = html + (past ? '' : `<p class="hint">${HINTS.area}</p>`) + areaListHtml();
      box.querySelectorAll('[data-alevel]').forEach((b) => (b.onclick = () => { areaLevel = b.dataset.alevel; renderInspector(); }));
      bindAreaList(box);
      return;
    }
  }
  const items = selItems();
  if (!items.length) { box.innerHTML = html + '<p class="hint">Click a place, a label, a river or a drawing on the map to edit it here. Ctrl+click adds more of the same kind.</p>'; return; }
  if (items.length > 1) return renderMulti(box, items);
  if (sel.type === 'place') {
    const p = findPlace(sel.key);
    if (!p) { sel = null; return renderInspector(); }
    const ic = iconFor(p), pk = pickOf(p.key), P = S.layers.places;
    html += `<p><b>${esc(nameIn(p.name, p.ko, p.local))}</b><br><span class="hint">${esc([p.region, p.country].filter(Boolean).join(', '))}${p.pop ? ' · ' + fmtPop(p.pop) : ''}<br>${coordText(p.at)}</span></p>
      ${p.key.startsWith('xy:') && pk ? `<label class="field">Name<input class="txt" id="xyEditName" value="${esc(p.name)}"></label><div class="coords"><label>Latitude<input type="number" class="txt" id="xyEditLat" step="any" min="-90" max="90" value="${p.at[1]}"></label><label>Longitude<input type="number" class="txt" id="xyEditLon" step="any" min="-180" max="180" value="${p.at[0]}"></label></div>` : ''}
      ${labelEditor('p:' + p.key, nameIn(p.name, p.ko, p.local))}
      <div class="row" style="margin-top:6px"><span style="flex:1">Icon</span>${iconBtn('data-dip="place"', ic, 'Icon for this place')}<button class="chip" id="insIconReset">Use group icon</button></div>
      ${pk ? `<label class="field">Group<select class="small" id="insGroup">${P.groups.map((g) => `<option value="${g.id}" ${groupOf(pk).id === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>` : `<button class="chip" id="insAddGrp">Add to “${esc((P.groups.find((g) => g.id === P.addTo) || P.groups[0]).name)}”</button>`}
      <div class="row"><button class="chip danger" id="insHide">Hide this place</button></div>`;
    box.innerHTML = html;
    bindLabelEditor('p:' + p.key, () => { refreshData(); renderInspector(); });
    if ($('xyEditName')) {
      $('xyEditName').onchange = (e) => { const n = e.target.value.trim(); if (n) { pk.name = pk.local = n; refreshData(); updatePanels(); renderInspector(); } };
      $('xyEditLat').onchange = $('xyEditLon').onchange = () => { const la = +$('xyEditLat').value, lo = +$('xyEditLon').value; if (isFinite(la) && isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180) { pk.at = [+lo.toFixed(5), +la.toFixed(5)]; refreshData(); renderInspector(); } };
    }
    box.querySelector('[data-dip]').onclick = (e) => openPop(e.currentTarget, placeIconTarget([{ p }], 'Icon for ' + nameIn(p.name, p.ko, p.local)));
    $('insIconReset').onclick = () => { delete S.icons[p.key]; refreshData(); renderInspector(); };
    if ($('insGroup')) $('insGroup').onchange = (e) => { pk.group = e.target.value; refreshData(); updatePanels(); };
    if ($('insAddGrp')) $('insAddGrp').onclick = () => { addPick(p); renderInspector(); };
    $('insHide').onclick = () => { P.hidden.push(p.key); P.picks = P.picks.filter((x) => x.key !== p.key); sel = null; refreshData(); renderInspector(); updatePanels(); };
  } else if (sel.type === 'label') {
    const group = sel.key.split(':')[0], M = S.layers.mountains, name = sel.key.slice(2), chosen = M.chosen.includes(name);
    html += `<p><b>${esc(sel.shown)}</b><br><span class="hint">${{ c: 'Country label', s: 'Sea or lake label', m: 'Mountain range' }[group]}</span></p>${labelEditor(sel.key, sel.shown)}
      <div class="row">${group === 'm' ? `<button class="chip ${chosen ? 'on' : ''}" id="mChoose">${chosen ? 'In my chosen ranges' : 'Add to my chosen ranges'}</button>` : ''}<button class="chip danger" id="insHide">Hide this label</button></div>`;
    box.innerHTML = html;
    bindLabelEditor(sel.key, () => { refresh(); renderInspector(); });
    if ($('mChoose')) $('mChoose').onclick = () => { M.chosen = chosen ? M.chosen.filter((x) => x !== name) : [...M.chosen, name]; refresh(); renderInspector(); updatePanels(); };
    $('insHide').onclick = () => { S.labels[sel.key] = { ...(S.labels[sel.key] || {}), hidden: true }; sel = null; refresh(); renderInspector(); updatePanels(); };
  } else if (sel.type === 'river') {
    const W = S.layers.water, key = 'r:' + sel.name, chosen = W.chosen.includes(sel.name);
    html += `<p><b>${esc(sel.label || 'Unnamed river')}</b><br><span class="hint">River</span></p>${labelEditor(key, sel.label)}
      <div class="row"><button class="chip danger" id="rvHide">Hide this river</button><button class="chip ${chosen ? 'on' : ''}" id="rvChoose">${chosen ? 'In my chosen rivers' : 'Add to my chosen rivers'}</button></div>`;
    box.innerHTML = html;
    bindLabelEditor(key, () => { refresh(); renderInspector(); });
    $('rvHide').onclick = () => { W.hidden.push(sel.name); W.chosen = W.chosen.filter((x) => x !== sel.name); sel = null; refresh(); renderInspector(); updatePanels(); };
    $('rvChoose').onclick = () => { W.chosen = chosen ? W.chosen.filter((x) => x !== sel.name) : [...W.chosen, sel.name]; refresh(); renderInspector(); updatePanels(); };
  } else if (sel.type === 'area') {
    html += `<p><b>${esc(S.lang === 'ko' && sel.ko ? sel.ko : sel.name)}</b><br><span class="hint">${Areas.isGroup(sel.key) ? `Joined area of ${(S.areas[sel.key]?.members || []).length}: one fill, one outline around the outside` : sel.key.startsWith('p:') ? 'Province or state' + (sel.country ? ', ' + esc(sel.country) : '') : sel.key.startsWith('h:') ? 'Past country (same style in every year)' : 'Country'}</span></p>` + areaEditorHtml([sel]);
    box.innerHTML = html; bindAreaEditor(box, [sel]);
  } else if (sel.type === 'drawing') {
    const d = drawingOf(sel);
    if (!d) { sel = null; return renderInspector(); }
    const upd = (patch) => { Object.assign(d, patch); refreshData(); renderInspector(); };
    const isPath = d.type === 'path';
    html += `<p><b>${isPath ? (d.closed ? 'Shape' : 'Line') : { pin: 'Pin', text: 'Text' }[d.type]}</b>${isPath ? `<br><span class="hint">${d.nodes.length} points${editor.node >= 0 && d.nodes[editor.node] ? ` · point ${editor.node + 1} selected (${{ auto: 'smooth', smooth: 'smooth', corner: 'corner' }[d.nodes[editor.node].mode]})` : ''}</span>` : ''}</p>`;
    if (d.type === 'pin') html += `<div class="coords"><label>Latitude<input type="number" class="txt" id="dLat" step="0.0001" min="-90" max="90" value="${d.a[1]}"></label><label>Longitude<input type="number" class="txt" id="dLon" step="0.0001" min="-180" max="180" value="${d.a[0]}"></label></div>
      <span class="hint">${coordText(d.a)}</span>
      <div class="row" style="margin-top:8px"><span style="flex:1">Icon</span>${iconBtn('data-dip="pin"', { shape: d.shape || 'circle', color: d.color, filled: d.filled ?? true }, 'Pin icon')}</div>`;
    if (d.type === 'text' || d.type === 'pin') html += `<label class="field">${d.type === 'pin' ? 'Label' : 'Text'}<input class="txt" id="dText" value="${esc(d.text)}" placeholder="${d.type === 'pin' ? 'No label' : ''}"></label>
      <div class="row"><button class="chip ${(d.bold ?? d.type === 'pin') ? 'on' : ''}" id="dBold"><b>B</b> Bold</button><button class="chip ${d.italic ? 'on' : ''}" id="dItalic"><i>I</i> Italic</button>
      <label class="check" style="margin-left:auto">Size<input type="number" class="txt" id="dSize" min="6" max="60" value="${d.size || (d.type === 'pin' ? 13 : 16)}" style="width:64px;padding:4px 6px"></label></div>`;
    if (d.type === 'text') html += `<div class="field">Colour${swatchRow(d.color)}</div>`;
    if (isPath) {
      html += `<div class="row"><span style="flex:1">${d.closed ? 'Outline' : 'Style'}</span>${lineBtn('data-dlp="one"', { color: d.color, style: d.dash, width: d.width, head: d.closed ? null : d.head }, d.closed ? 'Outline' : 'Line style')}</div>`;
      if (d.closed) html += `<div class="row"><span style="flex:1">Fill</span>${fillBtn('data-dfp="one"', d.fill || draft.shape.fill, 'Fill')}</div>`;
      html += `<div class="row">${d.nodes.length > 2 ? `<button class="chip" id="dClose">${d.closed ? 'Open the shape (make a line)' : 'Close into a shape'}</button>` : ''}${editor.node >= 0 ? `<button class="chip" id="dCorner">Make point ${d.nodes[editor.node]?.mode === 'corner' ? 'smooth' : 'a corner'}</button><button class="chip" id="dNodeDel">Delete point</button>` : ''}</div>
        <p class="hint">${PATH_HELP}</p>`;
    }
    html += `<button class="chip danger" id="dDel">Delete</button>`;
    box.innerHTML = html;
    box.querySelectorAll('[data-sc]').forEach((b) => (b.onclick = () => upd({ color: b.dataset.sc })));
    const sci = box.querySelector('[data-scustom]'); if (sci) sci.onchange = (e) => upd({ color: addColour(e.target.value) });
    if ($('dLat')) $('dLat').onchange = $('dLon').onchange = () => { const la = Math.max(-90, Math.min(90, +$('dLat').value)), lo = ((+$('dLon').value + 540) % 360) - 180; if (isFinite(la) && isFinite(lo)) upd({ a: [+lo.toFixed(5), +la.toFixed(5)] }); };
    if ($('dText')) $('dText').onchange = (e) => upd({ text: e.target.value });
    if ($('dSize')) $('dSize').onchange = (e) => upd({ size: +e.target.value || undefined });
    if ($('dBold')) $('dBold').onclick = () => upd({ bold: !(d.bold ?? d.type === 'pin') });
    if ($('dItalic')) $('dItalic').onclick = () => upd({ italic: !d.italic });
    const lb = box.querySelector('[data-dlp]'); if (lb) lb.onclick = (e) => openPop(e.currentTarget, drawLineTarget([d], d.closed ? 'Shape outline' : 'Line', !d.closed));
    const fb = box.querySelector('[data-dfp]'); if (fb) fb.onclick = (e) => openPop(e.currentTarget, drawFillTarget([d], 'Shape fill'));
    if ($('dClose')) $('dClose').onclick = () => { d.closed = !d.closed; if (d.closed && !d.fill) d.fill = { ...draft.shape.fill }; refreshData(); renderInspector(); };
    if ($('dCorner')) $('dCorner').onclick = () => { Paths.toggleCorner(d, editor.node); refreshData(); renderInspector(); };
    if ($('dNodeDel')) $('dNodeDel').onclick = () => { editor.deleteNode(); if (!drawingOf(sel)) sel = null; refreshData(); renderInspector(); };
    const pb = box.querySelector('[data-dip]'); if (pb) pb.onclick = (e) => openPop(e.currentTarget, placeIconTarget([{ d }], 'Pin icon'));
    $('dDel').onclick = () => { S.drawings = S.drawings.filter((x) => x.id !== d.id); sel = null; refreshData(); renderInspector(); };
  }
}
const areaLevelHtml = () => `<div class="seg" style="margin-bottom:8px"><button data-alevel="c" class="${areaLevel === 'c' ? 'on' : ''}">Countries</button><button data-alevel="p" class="${areaLevel === 'p' ? 'on' : ''}">Provinces and states</button></div>`;
$('inspector').addEventListener('click', (e) => { const b = e.target.closest('[data-alevel]'); if (b && !b.onclick) { areaLevel = b.dataset.alevel; renderInspector(); } });
// Fill and outline of selected countries, provinces or past countries
function areaEditorHtml(items) {
  const a = S.areas[items[0].key] || {};
  const f = { color: a.fill || AREA_DEFAULT.fill, opacity: a.fill ? a.opacity ?? AREA_DEFAULT.opacity : 0 };
  const l = a.line || { color: '#B3261E', style: 'solid', width: 2 };
  return `<div class="row"><span style="flex:1">Fill${a.fill ? '' : ' <span class="hint">(none)</span>'}</span>${fillBtn('data-afill', f, 'Fill colour')}${a.fill ? '<button class="chip" id="aNoFill">No fill</button>' : ''}</div>
    <div class="row"><span style="flex:1">Outline${a.line ? '' : ' <span class="hint">(ordinary border)</span>'}</span>${lineBtn('data-aline', l, 'Outline')}${a.line ? '<button class="chip" id="aNoLine">Ordinary</button>' : ''}</div>
    <div class="row">${items.length > 1 ? '<button class="chip on" id="aJoin">Join into one shape</button>' : ''}${items.length === 1 && Areas.isGroup(items[0].key) ? '<button class="chip" id="aSplit">Split apart</button>' : ''}${items.some((it) => S.areas[it.key]) ? '<button class="chip" id="aReset">Reset to normal</button>' : ''}</div>
    ${items.length > 1 ? '<p class="hint">Giving them a fill or outline joins them into one shape, with no lines between them.</p>' : ''}
    <p class="hint">Shapes come from Natural Earth: sharp down to about a single country; the sea is drawn over them so coasts stay crisp.</p>`;
}
function bindAreaEditor(box, items) {
  const tidy = () => { for (const it of items) { const a = S.areas[it.key]; if (a && !a.fill && !a.line) delete S.areas[it.key]; } refresh(); renderInspector(); };
  box.querySelector('[data-afill]').onclick = (e) => openPop(e.currentTarget, areaFillTarget(items, items.length > 1 ? `${items.length} areas: fill` : 'Fill'));
  box.querySelector('[data-aline]').onclick = (e) => openPop(e.currentTarget, areaLineTarget(items, items.length > 1 ? `${items.length} areas: outline` : 'Outline'));
  if ($('aNoFill')) $('aNoFill').onclick = () => { for (const it of items) if (S.areas[it.key]) { delete S.areas[it.key].fill; delete S.areas[it.key].opacity; } tidy(); };
  if ($('aNoLine')) $('aNoLine').onclick = () => { for (const it of items) if (S.areas[it.key]) delete S.areas[it.key].line; tidy(); };
  if ($('aReset')) $('aReset').onclick = () => { for (const it of items) delete S.areas[it.key]; if (items.some((it) => Areas.isGroup(it.key))) { sel = null; selMore = []; } tidy(); };
  if ($('aJoin')) $('aJoin').onclick = () => { const [g] = joinAreas(items); const a = S.areas[g.key]; if (!a.fill && !a.line) { a.fill = AREA_DEFAULT.fill; a.opacity = AREA_DEFAULT.opacity; } refresh(); renderInspector(); };
  if ($('aSplit')) $('aSplit').onclick = () => { splitArea(items[0].key); refresh(); renderInspector(); };
}
// The areas you have coloured, for the Countries tool's panel
function areaListHtml() {
  const mode = S.layers.borders.mode === 'past' ? 'h:' : null;
  const list = Object.entries(S.areas).filter(([k]) => (mode ? k.startsWith(mode) : !k.startsWith('h:')));
  if (!list.length) return '';
  return `<div class="sub" style="margin-top:10px">Coloured so far</div><div class="pills">${list.map(([k, v]) => `<span class="pill"><i class="fillprev small" style="background:${esc(v.fill || '#fff')};opacity:${v.fill ? 1 : 0.2}"></i>${esc(v.n || k.slice(2))}<button data-unarea="${esc(k)}" aria-label="Reset">×</button></span>`).join('')}</div>`;
}
function bindAreaList(box) { box.querySelectorAll('[data-unarea]').forEach((b) => (b.onclick = () => { delete S.areas[b.dataset.unarea]; refresh(); renderInspector(); })); }
function coordText(a) { const [lo, la] = a; return `${Math.abs(la).toFixed(4)}° ${la >= 0 ? 'N' : 'S'}, ${Math.abs(lo).toFixed(4)}° ${lo >= 0 ? 'E' : 'W'}`; }
function swatchRow(cur) {
  return `<div class="iconrow">${S.palette.map((c) => `<button class="swatch ${(cur || '').toUpperCase() === c ? 'on' : ''}" data-sc="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}<label class="addc" title="Add your own colour">+<input type="color" data-scustom value="#7E22CE" aria-label="Add your own colour"></label></div>`;
}
// Several things of one kind, edited together
function renderMulti(box, items) {
  const kind = kindOf(items[0]);
  const ds = items.map(drawingOf).filter(Boolean), places = items.filter((s) => s.type === 'place').map((s) => findPlace(s.key)).filter(Boolean);
  const areas = items.filter((s) => s.type === 'area');
  const names = [...places.map((p) => nameIn(p.name, p.ko, p.local)), ...areas.map((a) => a.name), ...ds.map((d) => d.text || (d.type === 'path' ? (d.closed ? 'Shape' : 'Line') : { pin: 'Pin', text: 'Text' }[d.type]))];
  let h = `<h2>Selected</h2>${tool === 'area' && S.layers.borders.mode === 'today' ? areaLevelHtml() : ''}<p><b>${items.length} ${KIND_NAME[kind]}</b></p><div class="pills">${names.slice(0, 30).map((n) => `<span class="pill" style="padding-right:10px">${esc(n)}</span>`).join('')}</div>
    <p class="hint">Changes apply to all of them. Ctrl+click one again to take it out.</p>`;
  if (kind === 'line' || kind === 'shape') h += `<div class="row"><span style="flex:1">${kind === 'shape' ? 'Outline' : 'Style'}</span>${lineBtn('data-dlp="multi"', { color: ds[0].color, style: ds[0].dash, width: ds[0].width, head: kind === 'shape' ? null : ds[0].head }, 'Line style for all')}</div>`;
  if (kind === 'shape') h += `<div class="row"><span style="flex:1">Fill</span>${fillBtn('data-dfp="multi"', ds[0].fill || draft.shape.fill, 'Fill for all')}</div>`;
  if (kind === 'area') h += areaEditorHtml(areas);
  if (kind === 'pin' || kind === 'labelled') {
    const first = places[0] ? iconFor(places[0]) : { shape: ds[0].shape || 'circle', color: ds[0].color, filled: ds[0].filled ?? true };
    h += `<div class="row"><span style="flex:1">Icon</span>${iconBtn('data-dip="multi"', first, 'Icon for all')}</div>`;
  }
  if (kind === 'labelled' || kind === 'text') h += `<div class="row" style="margin-top:6px"><button class="chip" id="mBold"><b>B</b> Bold</button><button class="chip" id="mItalic"><i>I</i> Italic</button><button class="chip" id="mPlain">Plain</button>
      <label class="check" style="margin-left:auto">Size<input type="number" class="txt" id="mSize" min="6" max="60" placeholder="—" style="width:64px;padding:4px 6px"></label></div>`;
  if (kind === 'text') h += `<div class="field">Colour${swatchRow('')}</div>`;
  if (ds.length) h += `<button class="chip danger" id="mDel">Delete ${ds.length === items.length ? 'all' : 'the drawn ones'}</button>`;
  box.innerHTML = h;
  const done = () => { refreshData(); renderInspector(); };
  const lb = box.querySelector('[data-dlp]'); if (lb) lb.onclick = (e) => openPop(e.currentTarget, drawLineTarget(ds, `${ds.length} ${KIND_NAME[kind]}`, kind === 'line'));
  const fb = box.querySelector('[data-dfp]'); if (fb) fb.onclick = (e) => openPop(e.currentTarget, drawFillTarget(ds, `${ds.length} shapes: fill`));
  if (kind === 'area') bindAreaEditor(box, areas);
  const ib = box.querySelector('[data-dip]'); if (ib) ib.onclick = (e) => openPop(e.currentTarget, placeIconTarget([...places.map((p) => ({ p })), ...ds.map((d) => ({ d }))], `Icon for ${items.length}`));
  const textStyle = (patch) => {
    for (const d of ds) Object.assign(d, patch);
    for (const p of places) { const k = 'p:' + p.key; S.labels[k] = { ...(S.labels[k] || {}), ...patch }; }
    done();
  };
  if ($('mBold')) $('mBold').onclick = () => textStyle({ bold: true });
  if ($('mItalic')) $('mItalic').onclick = () => textStyle({ italic: true });
  if ($('mPlain')) $('mPlain').onclick = () => textStyle({ bold: false, italic: false });
  if ($('mSize')) $('mSize').onchange = (e) => { const n = +e.target.value; if (n) textStyle({ size: n }); };
  box.querySelectorAll('[data-sc]').forEach((b) => (b.onclick = () => { ds.forEach((d) => (d.color = b.dataset.sc)); done(); }));
  const sci = box.querySelector('[data-scustom]'); if (sci) sci.onchange = (e) => { const c = addColour(e.target.value); ds.forEach((d) => (d.color = c)); done(); };
  if ($('mDel')) $('mDel').onclick = () => { const ids = new Set(ds.map((d) => d.id)); S.drawings = S.drawings.filter((x) => !ids.has(x.id)); sel = null; selMore = []; done(); };
}

// ---------- Search (places list, and the whole world through OpenStreetMap's search) ----------
// Accents don't matter: "urumqi" finds Ürümqi, "sao paulo" finds São Paulo.
function searchLocal(q) {
  q = fold(q.trim()).toLowerCase(); if (q.length < 2) return [];
  const starts = [], has = [];
  for (const p of data.places) {
    const n = fold(p.name).toLowerCase(), k = (p.ko || '').toLowerCase(), l = fold(p.local).toLowerCase();
    if (n.startsWith(q) || k.startsWith(q) || l.startsWith(q)) starts.push(p); else if (n.includes(q) || k.includes(q)) has.push(p);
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
function addPick(p, groupId) {
  const P = S.layers.places, g = groupId || P.addTo || P.groups[0].id;
  if (!isPick(p.key)) P.picks.push({ key: p.key, name: p.name, ko: p.ko || null, local: p.local || null, at: p.at, country: p.country || '', region: p.region || '', pop: p.pop || 0, capital: !!p.capital, group: g });
  P.hidden = P.hidden.filter((x) => x !== p.key); P.on = true;
  refresh(); updatePanels();
}

// ---------- Left panel: layers ----------
function layerHead(key, name, count) {
  const on = S.layers[key].on, open = !!S.open[key];
  return `<div class="lhead"><button class="lname" data-open="${key}" aria-expanded="${open}"><span class="caret">${open ? '▾' : '▸'}</span>${name}</button><span class="count">${esc(count || '')}</span>
    <button class="sw ${on ? 'on' : ''}" data-toggle="${key}" aria-pressed="${on}" aria-label="Show ${name}"><span></span></button></div>`;
}
const chk = (path, label, on, extra = '') => `<div class="orow"><label class="check"><input type="checkbox" data-opt="${path}" ${on ? 'checked' : ''}>${label}</label>${extra}</div>`;
const aaBtn = (path, on, what) => `<button class="ib aa ${on ? 'on' : ''}" data-aa="${path}" aria-pressed="${on}" title="${on ? 'Hide' : 'Show'} ${what} names" aria-label="Show ${what} names">Aa</button>`;
const lpBtn = (key) => { const t = lineTarget(key); return lineBtn(`data-lp="${key}"`, t.get(), t.title + ': line style'); };
const ipBtn = (key) => { const t = iconTarget(key); return iconBtn(`data-ip="${key}"`, t.get(), t.title); };
function updatePanels() {
  const L = S.layers, el = $('layers'), scroller = $('left'), scroll = scroller.scrollTop;
  let h = '';
  // Borders
  const B = L.borders, yi = Math.max(0, YEARS.indexOf(B.year));
  h += `<div class="layer">${layerHead('borders', 'Borders', B.mode === 'past' ? yearText(B.year) : 'today')}`;
  if (S.open.borders) h += `<div class="lbody">
      <div class="seg" style="align-self:flex-start;margin-top:8px"><button data-bmode="today" class="${B.mode === 'today' ? 'on' : ''}">Today</button><button data-bmode="past" class="${B.mode === 'past' ? 'on' : ''}">In history</button></div>
      ${B.mode === 'past' ? `<div class="year"><div class="yearRow"><span>Year</span><strong>${yearText(B.year)}</strong></div><input id="year" type="range" min="0" max="${YEARS.length - 1}" value="${yi}" aria-label="Year"><span class="hint">49 snapshots from 3000 BC to 2010. Past borders are approximate.</span></div>` : ''}
      ${chk('borders.countries', 'Countries', B.countries, B.countries ? lpBtn('borders') + aaBtn('borders.names', B.names, 'country') : '')}
      ${B.mode === 'today' ? chk('borders.provinces', 'Provinces and states', B.provinces, B.provinces ? lpBtn('prov') + aaBtn('borders.provNames', B.provNames, 'province') : '') : ''}
      ${B.mode === 'past' ? chk('borders.fill', 'Colour each country', B.fill) : ''}</div>`;
  h += '</div>';
  // Water
  const W = L.water;
  h += `<div class="layer">${layerHead('water', 'Rivers, lakes and seas', '')}`;
  if (S.open.water) h += `<div class="lbody">${chk('water.rivers', 'Rivers', W.rivers, W.rivers ? lpBtn('rivers') + aaBtn('water.riverNames', W.riverNames, 'river') : '')}
      ${W.rivers ? `<div class="indent">${chk('water.small', 'Small streams too (when zoomed in)', W.small)}${chk('water.onlyChosen', 'Show only my chosen rivers', W.onlyChosen)}
      <span class="hint">Click a river on the map to hide it or add it to your chosen rivers.</span>
      <div class="pills">${W.chosen.map((n) => `<span class="pill">${esc(n)}<button data-unchoose="${esc(n)}" aria-label="Remove">×</button></span>`).join('')}${W.hidden.map((n) => `<span class="pill off">${esc(n)}<button data-unhideriver="${esc(n)}" aria-label="Show again">×</button></span>`).join('')}</div></div>` : ''}
      ${chk('water.seaNames', 'Sea, ocean and lake names', W.seaNames)}${chk('water.seaFloor', 'Show the shape of the sea floor (shading)', W.seaFloor)}</div>`;
  h += '</div>';
  // Terrain
  const T = L.terrain;
  h += `<div class="layer">${layerHead('terrain', 'Terrain', '')}`;
  if (S.open.terrain) h += `<div class="lbody"><label class="check">Shading<input type="range" id="shade" min="0" max="1" step="0.05" value="${T.shade}"></label>
      ${chk('terrain.colors', 'Colours by height (green lowlands to brown mountains)', T.colors)}
      ${chk('terrain.three', '3D mountains', T.three)}
      ${T.three ? `<div class="indent"><label class="check">Height ×<input type="range" id="exag" min="1" max="4" step="0.25" value="${T.exag}"></label><span class="hint">To tilt the map: right-drag, or hold Ctrl and drag. Height × makes mountains taller than real, so they read better.</span></div>` : ''}</div>`;
  h += '</div>';
  // Land cover
  const C = L.cover;
  h += `<div class="layer">${layerHead('cover', 'Forests, ice and deserts', '')}`;
  if (S.open.cover) h += `<div class="lbody">${chk('cover.wood', 'Forests', C.wood)}${chk('cover.ice', 'Ice and glaciers', C.ice)}${chk('cover.sand', 'Sand and deserts', C.sand)}
      <span class="hint">Forests and deserts appear from about zoom 7 (zoomed in to a province or so); ice shows earlier. ${map.getZoom() < 6.5 ? `You are at zoom ${map.getZoom().toFixed(1)}.` : ''}</span></div>`;
  h += '</div>';
  // Mountains
  const M = L.mountains;
  h += `<div class="layer">${layerHead('mountains', 'Mountain ranges', '')}`;
  if (S.open.mountains) {
    const mq = fold(mtnQuery.trim()).toLowerCase();
    const mres = mq.length >= 2 ? data.mtns.filter((m) => fold(m.name).toLowerCase().includes(mq) || (m.ko || '').includes(mtnQuery.trim())).slice(0, 6) : [];
    h += `<div class="lbody">${chk('mountains.areas', 'Shade the ranges', M.areas)}${chk('mountains.names', 'Range names', M.names)}${chk('mountains.peaks', 'Peaks with heights (when zoomed in)', M.peaks)}
      ${chk('mountains.onlyChosen', 'Show only my chosen mountain ranges', M.onlyChosen)}
      ${M.onlyChosen ? `<div class="indent"><div class="pills">${M.chosen.map((n) => `<span class="pill">${esc(n)}<button data-unmtn="${esc(n)}" aria-label="Remove">×</button></span>`).join('') || '<span class="hint">None yet.</span>'}</div>
        <form class="search" id="mtnForm"><input id="mtnSearch" type="search" placeholder="Add a range: type a name" value="${esc(mtnQuery)}" autocomplete="off"></form>
        ${mres.length ? `<div class="results">${mres.map((m) => `<button data-addmtn="${esc(m.name)}">${esc(S.lang === 'ko' && m.ko ? m.ko : m.name)}</button>`).join('')}</div>` : ''}</div>` : ''}
      <span class="hint">Click a range on the map to restyle, hide or choose it.</span></div>`;
  }
  h += '</div>';
  // Roads
  const R = L.roads;
  h += `<div class="layer">${layerHead('roads', 'Highways and railways', '')}`;
  if (S.open.roads) h += `<div class="lbody">${chk('roads.motorways', 'Highways (motorways)', R.motorways, R.motorways || R.main ? lpBtn('roads') : '')}${chk('roads.main', 'Main roads', R.main)}${chk('roads.rail', 'Railways', R.rail)}<span class="hint">Today's roads and railways only.</span></div>`;
  h += '</div>';
  // Places
  const P = L.places, vis = data.visible;
  h += `<div class="layer">${layerHead('places', 'Places', P.on ? vis.length + ' in view' : '')}`;
  if (S.open.places) {
    const results = searchLocal(localQuery);
    h += `<div class="lbody"><span class="hint">Show places that match any of these</span>
      ${chk('places.popOn', 'by population', P.popOn, P.popOn ? ipBtn('pop') : '')}
      ${P.popOn ? `<div class="indent"><div class="row">over <input type="number" id="popMin" class="txt" min="0" step="100000" value="${P.popMin}" style="width:120px;padding:6px 8px" aria-label="Population over"></div>
        <div class="row">${[[500000, '500k'], [1000000, '1M'], [5000000, '5M']].map(([v, t]) => `<button class="chip ${P.popMin === v ? 'on' : ''}" data-pop="${v}">${t}</button>`).join('')}</div></div>` : ''}
      ${chk('places.capOn', 'Capitals', P.capOn, P.capOn ? ipBtn('cap') : '')}
      ${chk('places.majorOn', 'Major Cities', P.majorOn, P.majorOn ? ipBtn('maj') : '')}
      ${chk('places.more', 'All towns and villages as you zoom in', P.more)}
      <div class="sub" style="margin-top:10px">My groups</div>
      <span class="hint">Your places always show, whatever the filters. Each group has its own icon and text style, and its name goes in the legend.</span>
      ${P.groups.map((g) => { const members = P.picks.filter((pk) => groupOf(pk) === g); return `<div class="grp">
        <div class="orow"><input class="gname" data-gname="${g.id}" value="${esc(g.name)}" aria-label="Group name">${ipBtn('g:' + g.id)}${P.groups.length > 1 ? `<button class="ib" data-delgrp="${g.id}" title="Delete this group" aria-label="Delete group">×</button>` : ''}</div>
        <div class="pills">${members.map((p) => `<span class="pill ${P.hidden.includes(p.key) ? 'off' : ''}" style="${g.bold ? 'font-weight:700;' : 'font-weight:500;'}${g.italic ? 'font-style:italic' : ''}">${esc(nameIn(p.name, p.ko, p.local))}<button data-unpick="${esc(p.key)}" aria-label="Remove">×</button></span>`).join('') || '<span class="hint">No places yet.</span>'}</div></div>`; }).join('')}
      <button class="chip" id="newGroup">+ New group</button>
      <form class="search" id="pickForm" style="margin-top:6px"><input id="placeSearch" type="search" placeholder="Add a place: type a name" value="${esc(localQuery)}" autocomplete="off"></form>
      ${P.groups.length > 1 ? `<label class="check">Add to<select class="small" id="addTo">${P.groups.map((g) => `<option value="${g.id}" ${P.addTo === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>` : ''}
      ${results.length ? `<div class="results">${results.map((p) => `<button data-pick="${esc(p.key)}">${esc(nameIn(p.name, p.ko, p.local))}<small>${esc([p.region, p.country].filter(Boolean).join(', '))}${p.pop ? ' · ' + fmtPop(p.pop) : ''}</small></button>`).join('')}</div>` : ''}
      <details class="addxy" ${S.open.addxy ? 'open' : ''}><summary>Add a place by latitude and longitude</summary>
        <form id="xyForm" class="xyform" autocomplete="off">
          <label class="field">Name<input class="txt" id="xyName" placeholder="For example: Battle of Hastings" required></label>
          <div class="coords"><label>Latitude<input type="number" class="txt" id="xyLat" step="any" min="-90" max="90" placeholder="50.91" required></label><label>Longitude<input type="number" class="txt" id="xyLon" step="any" min="-180" max="180" placeholder="0.49" required></label></div>
          <span class="hint">North and east are positive, south and west negative (37.57, 126.98 is Seoul).</span>
          <button class="chip on" type="submit">Add place</button>
        </form></details>
      ${localQuery.trim().length >= 2 ? `<button class="chip" id="worldSearch">Search every place in the world for “${esc(localQuery.trim())}”</button>` : ''}
      ${remote ? (remote.length ? `<div class="results">${remote.map((p, i) => `<button data-rpick="${i}">${esc(nameIn(p.name, p.ko, p.local))}<small>${esc([p.kind, p.region, p.country].filter(Boolean).join(' · '))}</small></button>`).join('')}</div>` : '<p class="hint">Nothing found.</p>') : ''}
      ${P.hidden.length ? `<span class="hint">Hidden places (click × to show again)</span><div class="pills">${P.hidden.map((k) => `<span class="pill off">${esc(k.startsWith('xy:') ? 'Your place' : k.split('|')[0])}<button data-unhide="${esc(k)}" aria-label="Show again">×</button></span>`).join('')}</div>` : ''}
      <details class="inview" ${S.open.inview ? 'open' : ''}><summary>Places in view (${vis.length})</summary>
      <div class="list">${vis.slice(0, 150).map((p) => `<div class="check"><span>${esc(nameIn(p.name, p.ko, p.local))}</span><span class="why">${isPick(p.key) ? esc(groupOf(pickOf(p.key)).name) : placeReasons(p).join(', ')}</span><button class="chip" style="min-height:24px" data-hide="${esc(p.key)}">Hide</button></div>`).join('') || '<p class="hint">None in view.</p>'}</div></details></div>`;
  }
  h += '</div>';
  el.innerHTML = h;
  scroller.scrollTop = scroll;

  el.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => { const k = b.dataset.toggle; S.layers[k].on = !S.layers[k].on; if (S.layers[k].on) S.open[k] = true; refresh(); updatePanels(); }));
  el.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => { const k = b.dataset.open; S.open[k] = !S.open[k]; updatePanels(); }));
  el.querySelectorAll('[data-opt]').forEach((b) => (b.onchange = () => {
    const parts = b.dataset.opt.split('.'); let o = S.layers; while (parts.length > 1) o = o[parts.shift()]; o[parts[0]] = b.checked;
    const layer = b.dataset.opt.split('.')[0]; if (b.checked) S.layers[layer].on = true;
    refresh(); updatePanels();
  }));
  el.querySelectorAll('[data-aa]').forEach((b) => (b.onclick = () => { const [l, k] = b.dataset.aa.split('.'); S.layers[l][k] = !S.layers[l][k]; refresh(); updatePanels(); }));
  el.querySelectorAll('[data-lp]').forEach((b) => (b.onclick = () => openPop(b, lineTarget(b.dataset.lp))));
  el.querySelectorAll('[data-ip]').forEach((b) => (b.onclick = () => openPop(b, iconTarget(b.dataset.ip))));
  el.querySelectorAll('[data-bmode]').forEach((b) => (b.onclick = async () => { B.mode = b.dataset.bmode; if (B.mode === 'past') await loadHist(B.year); refresh(); updatePanels(); }));
  if ($('year')) {
    $('year').oninput = (e) => { B.year = YEARS[+e.target.value]; e.target.previousElementSibling.querySelector('strong').textContent = yearText(B.year); };
    $('year').onchange = async () => { setStatus('Loading borders for ' + yearText(B.year) + '…'); await loadHist(B.year); setStatus(''); refresh(); updatePanels(); };
  }
  if ($('shade')) $('shade').onchange = (e) => { T.shade = +e.target.value; refresh(); };
  if ($('exag')) $('exag').onchange = (e) => { T.exag = +e.target.value; refresh(); };
  el.querySelectorAll('[data-unchoose]').forEach((b) => (b.onclick = () => { W.chosen = W.chosen.filter((x) => x !== b.dataset.unchoose); refresh(); updatePanels(); }));
  el.querySelectorAll('[data-unhideriver]').forEach((b) => (b.onclick = () => { W.hidden = W.hidden.filter((x) => x !== b.dataset.unhideriver); refresh(); updatePanels(); }));
  el.querySelectorAll('[data-unmtn]').forEach((b) => (b.onclick = () => { M.chosen = M.chosen.filter((x) => x !== b.dataset.unmtn); refresh(); updatePanels(); }));
  el.querySelectorAll('[data-addmtn]').forEach((b) => (b.onclick = () => { if (!M.chosen.includes(b.dataset.addmtn)) M.chosen.push(b.dataset.addmtn); mtnQuery = ''; refresh(); updatePanels(); }));
  const ms = $('mtnSearch');
  if (ms) ms.oninput = (e) => { mtnQuery = e.target.value; const pos = e.target.selectionStart; updatePanels(); const n = $('mtnSearch'); n.focus(); n.setSelectionRange(pos, pos); };
  if ($('mtnForm')) $('mtnForm').onsubmit = (e) => { e.preventDefault(); el.querySelector('[data-addmtn]')?.click(); };
  el.querySelectorAll('[data-pop]').forEach((b) => (b.onclick = () => { P.popMin = +b.dataset.pop; P.popOn = true; refresh(); updatePanels(); }));
  if ($('popMin')) $('popMin').onchange = (e) => { P.popMin = Math.max(0, +e.target.value || 0); P.popOn = true; refresh(); updatePanels(); };
  el.querySelectorAll('[data-gname]').forEach((b) => { b.oninput = () => { P.groups.find((g) => g.id === b.dataset.gname).name = b.value; renderOverlay(); }; b.onchange = () => updatePanels(); });
  el.querySelectorAll('[data-delgrp]').forEach((b) => (b.onclick = () => {
    const id = b.dataset.delgrp; P.groups = P.groups.filter((g) => g.id !== id);
    P.picks = P.picks.filter((pk) => pk.group !== id); if (P.addTo === id) P.addTo = P.groups[0].id; refresh(); updatePanels();
  }));
  if ($('newGroup')) $('newGroup').onclick = () => {
    const n = P.groups.length, id = 'g' + (Math.max(0, ...P.groups.map((g) => +g.id.slice(1) || 0)) + 1);
    P.groups.push({ id, name: 'Group ' + (n + 1), icon: { shape: SHAPES[(n + 3) % 5], color: S.palette[(n % 3) + 1] || '#1D4ED8', filled: true, size: 7 }, bold: true, italic: false });
    P.addTo = id; updatePanels(); renderOverlay();
    const inp = el.querySelector(`[data-gname="${id}"]`); if (inp) { inp.focus(); inp.select(); }
  };
  if ($('addTo')) $('addTo').onchange = (e) => { P.addTo = e.target.value; };
  el.querySelectorAll('[data-unpick]').forEach((b) => (b.onclick = () => { P.picks = P.picks.filter((x) => x.key !== b.dataset.unpick); refresh(); updatePanels(); }));
  el.querySelectorAll('[data-unhide]').forEach((b) => (b.onclick = () => { P.hidden = P.hidden.filter((x) => x !== b.dataset.unhide); refresh(); updatePanels(); }));
  el.querySelectorAll('[data-hide]').forEach((b) => (b.onclick = () => { P.hidden.push(b.dataset.hide); P.picks = P.picks.filter((x) => x.key !== b.dataset.hide); refresh(); updatePanels(); }));
  const det = el.querySelector('details.inview'); if (det) det.ontoggle = () => { S.open.inview = det.open; };
  const pick = (p) => {
    addPick(p); localQuery = ''; remote = null; updatePanels();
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
  const xy = el.querySelector('details.addxy'); if (xy) xy.ontoggle = () => { S.open.addxy = xy.open; };
  if ($('xyForm')) $('xyForm').onsubmit = (e) => {
    e.preventDefault();
    const name = $('xyName').value.trim(), la = +$('xyLat').value, lo = +$('xyLon').value;
    if (!name || $('xyLat').value === '' || $('xyLon').value === '' || !isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) { setStatus('Give a name, a latitude from -90 to 90 and a longitude from -180 to 180.', 4000); return; }
    // A place you typed in behaves like one added from search: it goes in your group, with its label and icon
    pick({ key: 'xy:' + Date.now().toString(36), name, ko: null, local: name, at: [+lo.toFixed(5), +la.toFixed(5)], country: '', region: '' });
  };
}
let mtnQuery = '';
function updateVisible() {
  if (!data.visibleAll) return;
  let b; try { b = map.getBounds(); } catch { return; }
  const before = data.visible.length;
  data.visible = data.visibleAll.filter((p) => b.contains(p.at));
  const c = document.querySelector('[data-open="places"]'); if (c && S.layers.places.on) c.nextElementSibling.textContent = data.visible.length + ' in view';
  if (S.open.places && before !== data.visible.length && !document.activeElement?.closest?.('#layers')) updatePanels();
}
map.on('moveend', () => { updateVisible(); viewInfo(); });

// ---------- Right panel ----------
function updateRight() {
  $('styles').innerHTML = Object.entries(STYLES).map(([k, st]) => `<button data-style="${k}" class="${S.style === k ? 'on' : ''}"><i style="background:linear-gradient(90deg,${st.swatch[0]} 50%,${st.swatch[1]} 50%);border:1px solid #DDE2DF"></i>${st.name}</button>`).join('');
  $('styles').querySelectorAll('[data-style]').forEach((b) => (b.onclick = () => { S.style = b.dataset.style; updateRight(); refresh(); updatePanels(); }));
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
$('vReset').onclick = () => map.easeTo({ bearing: 0, pitch: 0, duration: 800 });
$('vWorld').onclick = () => map.flyTo({ zoom: 1.7, pitch: 0, bearing: 0, duration: 1500 });
$('btnHelp').onclick = () => $('dlgHelp').showModal();
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,textarea,select')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && (k === 'y' || (k === 'z' && e.shiftKey))) { history.redo(); e.preventDefault(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'z') { history.undo(); e.preventDefault(); return; }
  if (e.key === 'Enter' && editor.drawing) { editor.finish(); e.preventDefault(); return; }
  if (e.key === 'Escape') { if (popCtx) return closePop(); if (editor.drawing) return editor.finish(); setTool('select'); sel = null; selMore = []; refreshData(); renderInspector(); }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (tool === 'select' && selectedPath() && editor.node >= 0) { editor.deleteNode(); if (!drawingOf(sel)) sel = null; refreshData(); renderInspector(); e.preventDefault(); return; }
    const ids = new Set(selItems().filter((s) => s.type === 'drawing').map((s) => s.id));
    if (ids.size) { S.drawings = S.drawings.filter((d) => !ids.has(d.id)); sel = null; selMore = []; refreshData(); renderInspector(); }
  }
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
    const items = legendItems(), w = 200, h = 12 + items.length * 20, x = 12, y = src.clientHeight - 30 - h;
    if (items.length) {
      ctx.fillStyle = 'rgba(255,255,255,.94)'; ctx.strokeStyle = '#E6E9E7'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill(); ctx.stroke();
      items.forEach((it, i) => {
        const yy = y + 16 + i * 20; ctx.save();
        if (it.kind === 'icon') { const c2 = document.createElement('canvas'); c2.width = c2.height = 64; c2.getContext('2d').putImageData(makeIcon(iconId(it.ic)), 0, 0); ctx.drawImage(c2, x + 12, yy - 9, 18, 18); }
        else if (it.kind === 'grad') { const g = ctx.createLinearGradient(x + 10, 0, x + 32, 0); ['#A9C98F', '#E9E0A7', '#BE916A', '#E4E1DC'].forEach((c, j) => g.addColorStop(j / 3, c)); ctx.fillStyle = g; ctx.fillRect(x + 10, yy - 5, 22, 10); }
        else if (it.kind === 'swatch') { ctx.globalAlpha = it.alpha; ctx.fillStyle = it.color; ctx.fillRect(x + 10, yy - 5, 22, 10); }
        else {
          const v = it.v, lw = Math.max(1, Math.min(3, v.width * 1.2));
          if (v.style === 'band') { ctx.strokeStyle = v.band || STYLES[S.style].band; ctx.lineWidth = lw * 3 + 4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x + 12, yy); ctx.lineTo(x + 30, yy); ctx.stroke(); }
          ctx.lineCap = v.style === 'dotted' ? 'round' : 'butt'; ctx.strokeStyle = v.color; ctx.lineWidth = lw;
          if (v.style === 'dashed') ctx.setLineDash([lw * 3, lw * 2]); else if (v.style === 'dotted') ctx.setLineDash([0.01, lw * 2.2]);
          ctx.beginPath(); ctx.moveTo(x + 10, yy); ctx.lineTo(x + 32, yy); ctx.stroke();
        }
        ctx.restore(); ctx.fillStyle = '#14201A'; ctx.font = font(500, 12); ctx.fillText(it.label, x + 42, yy + 4);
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
  if (sel) { sel = null; selMore = []; refreshData(); renderInspector(); }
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
// Maps saved by v1.0 open too: their border look and place picks are carried over.
function migrate(st) {
  st = JSON.parse(JSON.stringify(st));
  if (st.lang === 'both') st.lang = 'en';
  const L = st.layers || {};
  if ((st.v || 2) < 3) {
    if (L.borders) { L.borders.line = { color: null, style: L.borders.look === 'dashed' ? 'dashed' : 'band', width: 0.9 }; L.borders.countries = true; L.borders.provNames = !!L.borders.provinces; }
    if (L.places && L.places.capIcon && L.places.capIcon.on === false) L.places.capIcon = { ...L.places.icon };
  }
  // v1 Lines and Curved Lines become editable paths (js/paths.js)
  if ((st.v || 2) < 4) st.drawings = (st.drawings || []).map((d) => (d.type === 'line' || d.type === 'curve' ? { ...Paths.fromOldLine(d), id: d.id } : d));
  return st;
}
async function openState(st) {
  const d = defaultState();
  st = migrate(st);
  S = { ...d, ...st, layers: Object.fromEntries(Object.entries(d.layers).map(([k, v]) => [k, { ...v, ...((st.layers || {})[k] || {}) }])) };
  S.v = 4; S.palette = S.palette || [...PALETTE]; S.areas = S.areas || {};
  S.layers.borders.line = { ...d.layers.borders.line, ...S.layers.borders.line };
  const P = S.layers.places; if (!P.groups || !P.groups.length) P.groups = d.layers.places.groups;
  for (const pk of P.picks) if (!P.groups.some((g) => g.id === pk.group)) pk.group = P.groups[0].id;
  if (!P.groups.some((g) => g.id === P.addTo)) P.addTo = P.groups[0].id;
  nextId = Math.max(1, ...S.drawings.map((x) => x.id + 1)); sel = null; selMore = []; closePop();
  if (editor) editor.cancel();
  if (S.layers.borders.mode === 'past') await loadHist(S.layers.borders.year);
  if (Object.keys(S.areas).some((k) => !k.startsWith('h:'))) await Areas.loadCountries().catch(() => {});
  await Promise.all(Areas.neededProvinceFiles(S.areas).map(Areas.loadProvinces));
  map.jumpTo(S.camera); updateRight(); updatePanels(); renderInspector(); refresh();
  history.reset();
}
$('btnNew').onclick = async () => { await openState(defaultState()); };

// ---------- Start ----------
setTool('select'); updateRight(); renderOverlay();
(async () => {
  try {
    await Promise.all([loadBase(), S.layers.borders.mode === 'past' ? loadHist(S.layers.borders.year) : null]);
    map.once('idle', () => setStatus(''));
    refresh(); updatePanels(); viewInfo(); history.reset();
    setTimeout(() => { if ($('status').textContent) setStatus('The map is taking a while. If it stays blank, check your internet connection.'); }, 12000);
  } catch (e) { setStatus('Could not load map data: ' + e.message); }
})();
window.atlas = { map, get state() { return S; }, get editor() { return editor; }, get history() { return history; }, get snapAt() { return snapAt; } };
