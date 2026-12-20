// Undo and redo for every change to the map, not just "remove the last drawing".
// After each change settles, the whole map state is copied (it is small). Undo puts the
// previous copy back. Panel folding and the camera position are not part of the history.
const SKIP = new Set(['open', 'camera']);
const snapshot = (S) => JSON.stringify(S, (k, v) => (SKIP.has(k) ? undefined : v));

export function createHistory({ getState, restore, limit = 100, wait = 350 }) {
  let past = [], future = [], current = null, timer = 0;
  const h = {
    // call after any change; quick runs of changes (a slider drag) become one step
    touch() { clearTimeout(timer); timer = setTimeout(h.commit, wait); },
    commit() {
      clearTimeout(timer);
      const s = snapshot(getState());
      if (s === current) return;
      if (current !== null) { past.push(current); if (past.length > limit) past.shift(); }
      current = s; future = [];
    },
    reset() { clearTimeout(timer); past = []; future = []; current = snapshot(getState()); },
    undo() { h.commit(); if (!past.length) return false; future.push(current); current = past.pop(); restore(JSON.parse(current)); return true; },
    redo() { h.commit(); if (!future.length) return false; past.push(current); current = future.pop(); restore(JSON.parse(current)); return true; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; }
  };
  return h;
}
