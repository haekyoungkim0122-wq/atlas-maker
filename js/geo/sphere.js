// Small sphere maths used by drawings: points as 3D unit vectors, the shortest route
// between two points (great circle), and a flat "stereographic" map centred on any point.
// Coordinates are [longitude, latitude] in degrees, as in GeoJSON.

export const D2R = Math.PI / 180, R2D = 180 / Math.PI, EARTH_KM = 6371;

export const vec = ([lo, la]) => { const c = Math.cos(la * D2R); return [c * Math.cos(lo * D2R), c * Math.sin(lo * D2R), Math.sin(la * D2R)]; };
export const toLL = (v) => [Math.atan2(v[1], v[0]) * R2D, Math.asin(Math.max(-1, Math.min(1, v[2]))) * R2D];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lin = (a, s, b, t) => [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t];

// Angle between two points, in radians (multiply by EARTH_KM for kilometres)
export const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(vec(a), vec(b)))));

// Spherical interpolation between two unit vectors
export function slerp(a, b, t) {
  const w = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
  if (w < 1e-9) return a;
  const s = Math.sin(w);
  return lin(a, Math.sin((1 - t) * w) / s, b, Math.sin(t * w) / s);
}

// The shortest route between two points, as points about every `stepDeg` degrees
export function greatCircle(a, b, stepDeg = 1) {
  const va = vec(a), vb = vec(b), n = Math.max(1, Math.min(180, Math.ceil(angle(a, b) * R2D / stepDeg)));
  const out = [];
  for (let k = 0; k <= n; k++) out.push(toLL(slerp(va, vb, k / n)));
  return out;
}

// Mean position of several points
export function centroid(lls) {
  let s = [0, 0, 0];
  for (const p of lls) s = lin(s, 1, vec(p), 1);
  return toLL(norm(s));
}

// ---- Stereographic flat map centred on a point ----
// It keeps angles true, so a smooth curve on it stays smooth on the globe, and it has no
// 180° seam near the centre. Good up to about a hemisphere around the centre.
export function makeFrame(centre) {
  const c = vec(centre);
  const e = Math.abs(c[2]) > 0.9999 ? [0, 1, 0] : norm(cross([0, 0, 1], c));
  return { c, e, n: cross(c, e) };
}
export function toPlane(F, ll) {
  const v = vec(ll), k = 2 / (1 + Math.max(-0.999, dot(v, F.c)));
  return [k * dot(v, F.e), k * dot(v, F.n)];
}
export function fromPlane(F, [x, y]) {
  const r = Math.hypot(x, y);
  if (r < 1e-12) return toLL(F.c);
  const a = 2 * Math.atan(r / 2);
  return toLL(lin(F.c, Math.cos(a), lin(F.e, x / r, F.n, y / r), Math.sin(a)));
}

// Make longitudes continuous (179 then 181, not 179 then -179), so a line crossing
// the 180° meridian isn't drawn the long way round.
export function unwrap(coords) {
  for (let i = 1; i < coords.length; i++) {
    let lo = coords[i][0];
    const prev = coords[i - 1][0];
    while (lo - prev > 180) lo -= 360;
    while (prev - lo > 180) lo += 360;
    coords[i] = [lo, coords[i][1]];
  }
  return coords;
}

// Is a point inside a GeoJSON Polygon or MultiPolygon? (flat test on longitude/latitude,
// good enough for picking a country under the mouse)
export function inGeometry(g, [x, y]) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  for (const poly of polys) {
    let inside = false;
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    if (inside) return true;
  }
  return false;
}
export function bboxOf(g) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c) => { if (typeof c[0] === 'number') { if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1]; if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1]; } else c.forEach(walk); };
  walk(g.coordinates);
  return b;
}
