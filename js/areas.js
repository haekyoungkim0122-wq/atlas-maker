// Countries, provinces and past countries as shapes you can select and restyle.
//
// Every area has a key that doesn't depend on where its shape came from:
//   'c:KOR'   a country today, by its ISO 3166-1 alpha-3 code (the same codes the map tiles use)
//   'p:KR-11' a province or state, by its ISO 3166-2 code (or Natural Earth's own code if it has none)
//   'h:Joseon' a past country, by its name in the historical borders (so a style carries across years)
//   'g:3'     several of the above joined into one shape (members listed, the shape is worked out)
// Your styles are saved as S.areas[key] = { fill, opacity, line: { color, style, width }, c: 'KOR', n: name }.
// A joined area also has members: [{ key, c, n }]; its outline runs only around the outside.
//
// Where the shapes come from is a "provider". Today the only one is Natural Earth (files in
// data/areas/). A later OpenStreetMap provider only needs to give shapes with the same keys,
// and saved maps keep working.
import { inGeometry, bboxOf } from './geo/sphere.js';

export const PROVIDERS = {
  naturalEarth: {
    name: 'Natural Earth',
    countries: 'data/areas/countries.json',
    provinces: (code) => `data/areas/prov/${code}.json`
  }
};
export const provider = PROVIDERS.naturalEarth;

const store = { countries: null, prov: {}, provList: [], loading: {} };
const fc = (features) => ({ type: 'FeatureCollection', features });

// Province files are plain GeoJSON, rounded to the same grid everywhere, so neighbouring
// provinces (even in different countries' files) share exactly the same border points and
// join without a seam. The countries file is TopoJSON, whose shared borders are exact too.
async function topo(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' (' + r.status + ')');
  const t = await r.json();
  const f = t.type === 'Topology' ? topojson.feature(t, t.objects[Object.keys(t.objects)[0]]).features : t.features;
  for (const x of f) x.bbox = bboxOf(x.geometry);
  return f;
}
export async function loadCountries() {
  if (!store.countries) store.countries = await (store.loading.c ||= topo(provider.countries));
  return store.countries;
}
// Province files are per country and loaded only when needed
export async function loadProvinces(code) {
  if (!code || store.prov[code]) return store.prov[code] || [];
  try { store.prov[code] = await (store.loading[code] ||= topo(provider.provinces(code))); } catch { store.prov[code] = []; }
  for (const f of store.prov[code]) f.properties.c = code;
  store.provList = Object.values(store.prov).flat();
  return store.prov[code];
}
export const countriesFC = () => fc(store.countries || []);
export const provincesFC = () => fc(store.provList);
export const countryCodeOf = (key) => (key && key.startsWith('c:') ? key.slice(2) : null);

// Which area is at a point? kind: 'c' (countries), 'p' (provinces, loads the country's file), 'h' (past, from features)
export async function areaAt(kind, ll, histFeatures) {
  const hit = (list) => list.find((f) => { const b = f.bbox || (f.bbox = bboxOf(f.geometry)); return ll[0] >= b[0] && ll[0] <= b[2] && ll[1] >= b[1] && ll[1] <= b[3] && inGeometry(f.geometry, ll); });
  if (kind === 'h') { const f = hit(histFeatures || []); return f && { key: f.properties.k, name: f.properties.NAME }; }
  const c = hit(await loadCountries());
  if (kind === 'c') return c && { key: c.properties.k, name: c.properties.n, ko: c.properties.ko };
  if (!c) return null;
  const code = countryCodeOf(c.properties.k), p = hit(await loadProvinces(code));
  return p ? { key: p.properties.k, name: p.properties.n, ko: p.properties.ko, c: code, country: c.properties.n } : null;
}

// MapLibre expressions for the styled areas of one kind ('c', 'p' or 'h')
export function styleExprs(areas, kind, fallback) {
  const list = Object.entries(areas || {}).filter(([k]) => k.startsWith(kind + ':'));
  const filled = list.filter(([, v]) => v.fill), lined = list.filter(([, v]) => v.line);
  const m = (arr, f, d) => (arr.length ? ['match', ['get', 'k'], ...arr.flatMap(([k, v]) => [k, f(v)]), d] : d);
  return {
    filledKeys: filled.map(([k]) => k),
    fillColor: m(filled, (v) => v.fill, fallback?.color ?? 'rgba(0,0,0,0)'),
    fillOpacity: m(filled, (v) => v.opacity ?? 0.6, fallback?.opacity ?? 0),
    lines: ['solid', 'dashed', 'dotted'].map((style) => {
      const these = lined.filter(([, v]) => (v.line.style || 'solid') === style);
      return { style, keys: these.map(([k]) => k), color: m(these, (v) => v.line.color, '#000'), width: m(these, (v) => v.line.width, 1) };
    }).filter((x) => x.keys.length)
  };
}
// Countries whose province files a saved map needs
export const neededProvinceFiles = (areas) => [...new Set(Object.entries(areas || {}).flatMap(([k, v]) => (isGroup(k) ? v.members : [{ key: k, c: v.c }])).filter((m) => m.key.startsWith('p:') && m.c).map((m) => m.c))];

// ---- Joined areas ----
const isGroup = (key) => key && key.startsWith('g:');
export { isGroup };
// The joined area a key belongs to, if any
export const groupOf = (areas, key) => Object.keys(areas || {}).find((g) => isGroup(g) && areas[g].members.some((m) => m.key === key)) || null;
// Members' codes, expanding any joined areas among the items
export function membersOf(areas, items) {
  const out = [];
  for (const it of items) for (const m of isGroup(it.key) ? (areas[it.key] || { members: [] }).members : [{ key: it.key, c: it.c || undefined, n: it.name }]) if (!out.some((x) => x.key === m.key)) out.push(m);
  return out;
}
function shapeOf(key, histFeatures) {
  const list = key.startsWith('c:') ? store.countries || [] : key.startsWith('p:') ? store.provList : key.startsWith('h:') ? histFeatures || [] : [];
  const f = list.find((x) => x.properties.k === key);
  return f && f.geometry;
}
const polys = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
const cache = new Map();
// One shape per joined area: the members merged, so the borders between them disappear.
// past: true for the history map (only 'h:' members), false for today's map.
export function groupsFC(areas, past, histFeatures, histYear) {
  const out = [];
  for (const [k, g] of Object.entries(areas || {})) {
    if (!isGroup(k)) continue;
    const ms = g.members.filter((m) => m.key.startsWith('h:') === past);
    const id = k + '|' + ms.map((m) => m.key).join(',') + '|' + (past ? histYear : store.provList.length + ':' + !!store.countries);
    let geom = cache.get(id);
    if (geom === undefined) {
      const parts = ms.map((m) => shapeOf(m.key, histFeatures)).filter(Boolean).map(polys);
      geom = null;
      if (parts.length) {
        try { const u = polygonClipping.union(...parts); geom = u.length ? { type: 'MultiPolygon', coordinates: u } : null; }
        catch { geom = { type: 'MultiPolygon', coordinates: parts.flat() }; }
      }
      cache.set(id, geom);
    }
    if (geom) out.push({ type: 'Feature', properties: { k }, geometry: geom });
  }
  return fc(out);
}
