// Editable paths: lines (open) and shapes (closed). Stored in the map's drawings list as
//   { id, type: 'path', closed, engine: 'planar', centre, nodes, color, width, dash, head, fill: { color, opacity } }
// Everything here changes the stored path only; drawing it on the map is done in app.js
// through curves.js. A future freehand tool only has to produce `nodes` (for example by
// fitting curves to the mouse trail) and can mark the path with source: 'freehand'.
import { engineOf, frameOf, handlesOf, quadToCubic, V2 } from './geo/curves.js';
import { angle, R2D, centroid } from './geo/sphere.js';

const round = (ll) => [+ll[0].toFixed(5), +ll[1].toFixed(5)];
const wrapLng = (lo) => ((((lo + 180) % 360) + 360) % 360) - 180;
export const cleanLL = (ll) => round([wrapLng(ll[0]), Math.max(-89.9, Math.min(89.9, ll[1]))]);

export function newPath(ll, style, closed = false) {
  return { type: 'path', closed, engine: 'planar', centre: cleanLL(ll), nodes: [{ p: cleanLL(ll), mode: 'auto' }], ...JSON.parse(JSON.stringify(style)) };
}
export const isOpen = (d) => d.type === 'path' && !d.closed;

// The flat map is centred where the path started. If the path grows far from there,
// move the centre to the middle of its points (handles keep their places on the globe).
export function keepCentre(path) {
  if (path.nodes.some((nd) => angle(nd.p, path.centre) * R2D > 70)) path.centre = cleanLL(centroid(path.nodes.map((nd) => nd.p)));
}

// Store an automatic node's current handles, so they can be dragged
export function materialize(path, i) {
  const nd = path.nodes[i];
  if (nd.mode !== 'auto') return;
  const E = engineOf(path), F = frameOf(path), h = handlesOf(path)[i];
  const hin = h.hin || (h.hout ? V2.sub(V2.mul(h.P, 2), h.hout) : h.P), hout = h.hout || V2.sub(V2.mul(h.P, 2), hin);
  nd.in = cleanLL(E.fromPlane(F, hin)); nd.out = cleanLL(E.fromPlane(F, hout)); nd.mode = 'smooth';
}

export function moveAnchor(path, i, ll) {
  const nd = path.nodes[i], E = engineOf(path), F = frameOf(path);
  const d = V2.sub(E.toPlane(F, ll), E.toPlane(F, nd.p));
  if (nd.mode !== 'auto') for (const k of ['in', 'out']) if (nd[k]) nd[k] = cleanLL(E.fromPlane(F, V2.add(E.toPlane(F, nd[k]), d)));
  nd.p = cleanLL(ll);
}

// Drag one handle. Smooth nodes mirror the other handle (C1); breakIt turns the node into a corner.
export function moveHandle(path, i, which, ll, breakIt = false) {
  const nd = path.nodes[i], E = engineOf(path), F = frameOf(path);
  if (nd.mode === 'auto') materialize(path, i);
  if (breakIt) nd.mode = 'corner';
  nd[which] = cleanLL(ll);
  if (nd.mode === 'smooth') { const P = E.toPlane(F, nd.p); nd[which === 'in' ? 'out' : 'in'] = cleanLL(E.fromPlane(F, V2.sub(V2.mul(P, 2), E.toPlane(F, ll)))); }
}

// While placing a new point: pull its handles out symmetrically
export function pullHandles(path, i, ll) {
  const nd = path.nodes[i], E = engineOf(path), F = frameOf(path), P = E.toPlane(F, nd.p);
  nd.mode = 'smooth'; nd.out = cleanLL(ll); nd.in = cleanLL(E.fromPlane(F, V2.sub(V2.mul(P, 2), E.toPlane(F, ll))));
}

// Double-click: smooth or automatic -> sharp corner with no handles -> automatic smooth
export function toggleCorner(path, i) {
  const nd = path.nodes[i];
  if (nd.mode === 'corner') { nd.mode = 'auto'; delete nd.in; delete nd.out; }
  else { nd.mode = 'corner'; nd.in = null; nd.out = null; }
}

export function insertNode(path, segIndex, ll) {
  path.nodes.splice(segIndex + 1, 0, { p: cleanLL(ll), mode: 'auto' });
  return segIndex + 1;
}

// Returns false when the path has too few points left and should be deleted
export function removeNode(path, i) {
  path.nodes.splice(i, 1);
  if (path.closed && path.nodes.length < 3) path.closed = false;
  return path.nodes.length >= 2;
}

// A v1 "Line" or "Curved Line" ({ a, b, bend }) as a two-point path
export function fromOldLine(d) {
  const { a, b, bend, type, ...style } = d;
  let [x1, y1] = a, [x2, y2] = b;
  if (x2 - x1 > 180) x2 -= 360; else if (x1 - x2 > 180) x2 += 360;
  const path = { ...style, type: 'path', closed: false, engine: 'planar', centre: cleanLL(centroid([a, b])), nodes: [{ p: a, mode: 'corner', in: null, out: null }, { p: b, mode: 'corner', in: null, out: null }] };
  if (type === 'curve' && bend) {
    // the old control point, in longitude/latitude with east-west squeezed by the latitude
    const k = Math.cos(((y1 + y2) / 2) * Math.PI / 180), dx = (x2 - x1) * k, dy = y2 - y1;
    const c = [(x1 + x2) / 2 - (dy * bend) / k, (y1 + y2) / 2 + dx * bend];
    const [h1, h2] = quadToCubic([x1, y1], c, [x2, y2]);
    path.nodes[0].out = cleanLL(h1); path.nodes[1].in = cleanLL(h2);
  }
  return path;
}
