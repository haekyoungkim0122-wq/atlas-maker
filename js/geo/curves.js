// Turning a stored path (points and handles in longitude/latitude) into the many points
// the map draws. Nothing here touches the map or the page, so it can be tested on its own.
//
// A path:
//   { closed: false, engine: 'planar', centre: [lng, lat],
//     nodes: [{ p: [lng, lat], mode: 'auto' | 'smooth' | 'corner', in: [lng, lat] | null, out: [lng, lat] | null }] }
//   auto   = handles worked out from the neighbours (Catmull-Rom), so the curve is smooth (C1) by itself
//   smooth = handles stored; the editor keeps them mirrored (C1)
//   corner = handles stored and independent, or missing; a segment with no handles at
//            either end is drawn as the shortest route over the globe (great circle)
//
// "Engines" decide how a curved segment is drawn. Each engine has
//   frame(path)                 -> whatever the engine needs (cached per path centre)
//   toPlane(frame, ll), fromPlane(frame, xy)   -> the flat coordinates the editor works in
//   curve(frame, p0, c1, c2, p1, n)            -> n + 1 points in longitude/latitude
// 'planar' (used now): a Bézier curve on a stereographic map centred on the path.
// 'sphere' (ready, not offered yet): the same control points, but interpolated along the
// globe's surface (spherical de Casteljau). A path picks one with path.engine.
import { makeFrame, toPlane, fromPlane, vec, toLL, slerp, greatCircle, angle, unwrap, R2D } from './sphere.js';

const bez = (p0, c1, c2, p1, t) => {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * p0[0] + b * c1[0] + c * c2[0] + d * p1[0], a * p0[1] + b * c1[1] + c * c2[1] + d * p1[1]];
};

export const ENGINES = {
  planar: {
    frame: (path) => makeFrame(path.centre),
    toPlane, fromPlane,
    curve(F, p0, c1, c2, p1, n) { const out = []; for (let k = 0; k <= n; k++) out.push(fromPlane(F, bez(p0, c1, c2, p1, k / n))); return out; }
  },
  sphere: {
    frame: (path) => makeFrame(path.centre),
    toPlane, fromPlane,
    curve(F, p0, c1, c2, p1, n) {
      const V = [p0, c1, c2, p1].map((q) => vec(fromPlane(F, q))), out = [];
      for (let k = 0; k <= n; k++) {
        let L = V;
        while (L.length > 1) { const nx = []; for (let i = 0; i < L.length - 1; i++) nx.push(slerp(L[i], L[i + 1], k / n)); L = nx; }
        out.push(toLL(L[0]));
      }
      return out;
    }
  }
};
export const engineOf = (path) => ENGINES[path.engine] || ENGINES.planar;

const frames = new WeakMap();
export function frameOf(path) {
  const key = path.engine + '|' + path.centre;
  const hit = frames.get(path);
  if (hit && hit.key === key) return hit.F;
  const F = engineOf(path).frame(path);
  frames.set(path, { key, F });
  return F;
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1]], sub = (a, b) => [a[0] - b[0], a[1] - b[1]], mul = (a, k) => [a[0] * k, a[1] * k];
export const V2 = { add, sub, mul };

// Handles of every node in flat coordinates: [{ P, hin, hout }] (hin/hout null when missing)
export function handlesOf(path, nodes = path.nodes) {
  const E = engineOf(path), F = frameOf(path), n = nodes.length, cl = path.closed && n > 2;
  const P = nodes.map((nd) => E.toPlane(F, nd.p));
  return nodes.map((nd, i) => {
    if (nd.mode !== 'auto') return { P: P[i], hin: nd.in ? E.toPlane(F, nd.in) : null, hout: nd.out ? E.toPlane(F, nd.out) : null };
    if (n < 2) return { P: P[i], hin: null, hout: null };
    const prev = i > 0 ? P[i - 1] : cl ? P[n - 1] : null, next = i < n - 1 ? P[i + 1] : cl ? P[0] : null;
    if (prev && next) { const T = mul(sub(next, prev), 1 / 6); return { P: P[i], hin: sub(P[i], T), hout: add(P[i], T) }; }
    if (next) return { P: P[i], hin: null, hout: add(P[i], mul(sub(next, P[i]), 1 / 3)) };
    return { P: P[i], hin: add(P[i], mul(sub(prev, P[i]), 1 / 3)), hout: null };
  });
}

// The segments between nodes
export function segmentsOf(path, nodes = path.nodes) {
  const H = handlesOf(path, nodes), n = nodes.length, m = path.closed && n > 2 ? n : n - 1, out = [];
  for (let i = 0; i < m; i++) { const j = (i + 1) % n; out.push({ i, j, a: H[i], b: H[j], straight: !H[i].hout && !H[j].hin }); }
  return out;
}

// One segment as points in longitude/latitude
export function sampleSegment(path, s, nodes = path.nodes) {
  if (s.straight) return greatCircle(nodes[s.i].p, nodes[s.j].p, 1);
  const deg = angle(nodes[s.i].p, nodes[s.j].p) * R2D;
  const n = Math.max(16, Math.min(96, Math.round(deg * 3)));
  return engineOf(path).curve(frameOf(path), s.a.P, s.a.hout || s.a.P, s.b.hin || s.b.P, s.b.P, n);
}

// The whole path: { coords, seg } where seg[k] is the segment index of coords[k].
// Longitudes are made continuous; a closed path's last point repeats its first.
export function samplePath(path, nodes = path.nodes) {
  const coords = [], seg = [];
  if (nodes.length < 2) return { coords, seg };
  segmentsOf(path, nodes).forEach((s, si) => {
    const pts = sampleSegment(path, s, nodes);
    (coords.length ? pts.slice(1) : pts).forEach((p) => { coords.push(p); seg.push(si); });
  });
  unwrap(coords);
  return { coords, seg };
}

// A quadratic Bézier (one control point, used by v1 "Curved Line") as a cubic one:
// the two handles sit 2/3 of the way from each end to the control point.
export const quadToCubic = (p0, c, p1) => [add(p0, mul(sub(c, p0), 2 / 3)), add(p1, mul(sub(c, p1), 2 / 3))];
