// Mouse and touch editing of paths on the map, like a vector editor's pen tool.
//   Drawing (Line or Shape tool): click to add a point, drag while adding to pull out its
//   handles, click the first point to close a shape; double-click, Enter or Esc finishes.
//   Hold Space and drag to move the globe while drawing.
//   Editing (Select tool, one path selected): drag points and handles, Alt-drag a handle for a
//   sharp corner, double-click a point to switch smooth/corner, click on the line to add a point.
// The editor keeps only what is being dragged; the paths themselves live in the map state.
import { samplePath, handlesOf, engineOf, frameOf } from './geo/curves.js';
import { angle } from './geo/sphere.js';
import * as P from './paths.js';

const fc = (features) => ({ type: 'FeatureCollection', features });
const pt = (c, props) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: c } });
const ln = (c, props) => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: c } });

// ctx: { map, tool(), selectedPath(), createPath(ll, closed), removePath(path), changed(path), finished(path), snap(e), selectNode(i) }
export function createPathEditor(ctx) {
  const { map } = ctx;
  let drawing = null, node = -1, drag = null, hover = null, consumed = false, space = false, lastDown = { t: 0, i: -1 };
  const ll = (e) => P.cleanLL([e.lngLat.lng, e.lngLat.lat]);
  const isPen = () => ctx.tool() === 'line' || ctx.tool() === 'shape';
  const active = () => drawing || (ctx.tool() === 'select' ? ctx.selectedPath() : null);

  // Is a point on the side of the globe we can see? (project and back again)
  const visible = (c) => { const p = map.project(c), b = map.unproject(p); return angle([b.lng, b.lat], c) < 0.002; };
  const screen = (c) => { const p = map.project(c); return [p.x, p.y]; };
  const near = (c, e, r) => { const [x, y] = screen(c); return Math.hypot(x - e.point.x, y - e.point.y) < r && visible(c); };
  const showHandles = (path, i) => (drawing ? i === path.nodes.length - 1 && path.nodes[i].mode !== 'auto' : node < 0 ? path.nodes[i].mode !== 'auto' : Math.abs(i - node) <= 1 || (path.closed && (i === 0 || node === 0) && Math.abs(i - node) === path.nodes.length - 1));

  function handleLLs(path) {
    const E = engineOf(path), F = frameOf(path);
    return handlesOf(path).map((h) => ({ hin: h.hin && E.fromPlane(F, h.hin), hout: h.hout && E.fromPlane(F, h.hout) }));
  }
  function hitTest(path, e) {
    const H = handleLLs(path);
    for (let i = path.nodes.length - 1; i >= 0; i--) {
      if (!showHandles(path, i)) continue;
      for (const k of ['in', 'out']) { const h = H[i]['h' + k]; if (h && near(h, e, 9)) return { kind: 'handle', i, k }; }
    }
    for (let i = path.nodes.length - 1; i >= 0; i--) if (near(path.nodes[i].p, e, 10)) return { kind: 'node', i };
    if (!drawing) {
      const { coords, seg } = samplePath(path);
      let best = null, bd = 7;
      coords.forEach((c, k) => { const [x, y] = screen(c), d = Math.hypot(x - e.point.x, y - e.point.y); if (d < bd && visible(c)) { bd = d; best = { kind: 'line', seg: seg[k], at: c }; } });
      return best;
    }
    return null;
  }

  function down(e) {
    consumed = false;
    if (space || (e.originalEvent && e.originalEvent.button > 0)) return;
    if (e.points && e.points.length > 1) return;
    if (isPen()) {
      const path = drawing;
      if (path && path.nodes.length > 2 && near(path.nodes[0].p, e, 10)) { e.preventDefault(); consumed = true; path.closed = true; finish(); return; }
      const at = ctx.snap(e) || ll(e);
      e.preventDefault(); consumed = true;
      if (!path) { drawing = ctx.createPath(at, ctx.tool() === 'shape'); drawing.closed = false; drawing._shape = ctx.tool() === 'shape'; }
      else { drawing.nodes.push({ p: at, mode: 'auto' }); P.keepCentre(drawing); }
      node = drawing.nodes.length - 1;
      drag = { kind: 'new', i: node, x: e.point.x, y: e.point.y, moved: false };
      ctx.changed(drawing);
      return;
    }
    const path = active(); if (!path) return;
    const h = hitTest(path, e); if (!h) return;
    e.preventDefault(); consumed = true;
    if (h.kind === 'line') { node = P.insertNode(path, h.seg, h.at); drag = { kind: 'node', i: node }; ctx.changed(path); ctx.selectNode(node); return; }
    const now = performance.now();
    if (h.kind === 'node' && lastDown.i === h.i && now - lastDown.t < 400) { P.toggleCorner(path, h.i); lastDown = { t: 0, i: -1 }; node = h.i; ctx.changed(path); ctx.selectNode(node); return; }
    if (h.kind === 'node') lastDown = { t: now, i: h.i };
    node = h.i; drag = { ...h }; ctx.selectNode(node); ctx.changed(path);
  }
  function move(e) {
    if (isPen() && drawing && !drag) { hover = ctx.snap(e) || ll(e); ctx.changed(drawing, true); return; }
    if (!drag) return;
    const path = active(); if (!path) { drag = null; return; }
    const at = ll(e);
    if (drag.kind === 'new') {
      if (!drag.moved && Math.hypot(e.point.x - drag.x, e.point.y - drag.y) < 5) return;
      drag.moved = true; P.pullHandles(path, drag.i, at);
    } else if (drag.kind === 'node') P.moveAnchor(path, drag.i, ctx.snap(e) || at);
    else if (drag.kind === 'handle') P.moveHandle(path, drag.i, drag.k, at, !!(e.originalEvent && e.originalEvent.altKey));
    ctx.changed(path, true);
  }
  function up() { if (!drag) return; const path = active(); drag = null; if (path) { P.keepCentre(path); ctx.changed(path); } }
  function dbl(e) {
    if (!isPen() && !consumed) return;
    e.preventDefault();
    if (isPen() && drawing) {
      // the two clicks of a double-click added two points on the same spot: keep one
      const n = drawing.nodes;
      while (n.length > 1 && angle(n[n.length - 1].p, n[n.length - 2].p) < 1e-6) n.pop();
      finish();
    }
  }
  function finish() {
    const path = drawing; if (!path) return;
    drawing = null; hover = null; node = -1; drag = null;
    if (path._shape && path.nodes.length > 2) path.closed = true;
    delete path._shape;
    if (path.nodes.length < 2) { ctx.removePath(path); ctx.finished(null); return; }
    P.keepCentre(path); ctx.finished(path);
  }

  map.on('mousedown', down); map.on('touchstart', down);
  map.on('mousemove', move); map.on('touchmove', move);
  map.on('mouseup', up); map.on('touchend', up);
  map.on('dblclick', dbl);
  addEventListener('keydown', (e) => { if (e.code === 'Space' && !e.target.closest('input,textarea,select,button')) { space = true; if (isPen()) e.preventDefault(); } });
  addEventListener('keyup', (e) => { if (e.code === 'Space') space = false; });

  return {
    get drawing() { return drawing; },
    get node() { return node; },
    set node(i) { node = i; },
    finish,
    cancel() { if (drawing) finish(); node = -1; drag = null; hover = null; },
    consumeClick() { const c = consumed; consumed = false; return c; },
    // Delete the selected point; returns true if it did something
    deleteNode() {
      const path = active(); if (!path || node < 0 || node >= path.nodes.length) return false;
      if (!P.removeNode(path, node)) ctx.removePath(path);
      node = -1; ctx.changed(path); return true;
    },
    // Points, handles and the rubber band for the map overlay
    features() {
      const path = active(), pts = [], lines = [];
      if (!path || !path.nodes) return { pts: fc(pts), lines: fc(lines) };
      const H = handleLLs(path);
      path.nodes.forEach((nd, i) => {
        if (showHandles(path, i)) for (const h of [H[i].hin, H[i].hout]) if (h) { lines.push(ln([nd.p, h], { kind: 'bar' })); pts.push(pt(h, { kind: 'h' })); }
        pts.push(pt(nd.p, { kind: 'a', sel: i === node ? 1 : 0, corner: nd.mode === 'corner' ? 1 : 0, first: drawing && i === 0 && nd && path.nodes.length > 2 ? 1 : 0 }));
      });
      if (drawing && hover && path.nodes.length) {
        const tmp = [...path.nodes.slice(-2), { p: hover, mode: 'auto' }];
        lines.push(ln(samplePath({ ...path, closed: false }, tmp).coords.slice(-60), { kind: 'preview' }));
      }
      return { pts: fc(pts), lines: fc(lines) };
    }
  };
}
