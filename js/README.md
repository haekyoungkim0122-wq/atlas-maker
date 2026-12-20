# How the drawing code fits together (v3.0)

`app.js` builds the page and the map. The pieces below hold the drawing and area logic, each
in its own file, so a later change to one doesn't ripple through the others.

| File | What it does | Talks to the map? |
|---|---|---|
| `geo/sphere.js` | Sphere maths: shortest route (great circle), the flat stereographic map centred on a point, point-in-shape tests | No |
| `geo/curves.js` | Turns a stored path into points to draw. Holds the curve "engines" | No |
| `paths.js` | Changes a stored path: new path, move a point or handle, add or delete a point, corner/smooth, convert v1 lines | No |
| `pathEditor.js` | Mouse and touch: the pen tool, dragging points and handles, the overlay of points and handles | Yes |
| `history.js` | Undo and redo of any change (copies of the map state) | No |
| `areas.js` | Country, province and past-country shapes, their keys, the colours you give them, and joined areas (merged with polygon-clipping, `lib/polygon-clipping.min.js`) | No (gives styles to `app.js`) |

## A path, as it is saved

```js
{ id: 3, type: 'path', closed: false, engine: 'planar', centre: [76, 39.5],
  nodes: [
    { p: [108.9, 34.3], mode: 'auto' },                                   // handles worked out automatically
    { p: [94.7, 40.1], mode: 'smooth', in: [97.1, 39.0], out: [92.2, 41.3] }, // handles mirrored (C1)
    { p: [67.0, 39.7], mode: 'corner', in: null, out: null }              // sharp; no handles = shortest route
  ],
  color: '#B3261E', width: 3, dash: 'solid', head: 'end',
  fill: { color: '#15803D', opacity: 0.25 } }                             // used when closed
```

Only these points and handles are saved, in longitude and latitude. The line you see is
worked out again on every redraw, so the way it is drawn can change without touching saved maps.

## Planned upgrades and where they go

- **Spherical maths (maybe).** `geo/curves.js` already has a second engine, `sphere`, that
  interpolates along the globe's surface instead of on the flat map. A path uses it if its
  `engine` is `'sphere'`. Offering it means adding a switch in the line editor; nothing else changes.
- **Freehand drawing (likely).** A freehand tool records the mouse trail, fits Bézier curves to
  it, and stores the result as ordinary `nodes` (it can add `source: 'freehand'`). Editing,
  saving, undo and export then work as they do for any path. The tool itself goes in
  `pathEditor.js` next to the pen tool.
- **Borders and provinces from OpenStreetMap (very likely).** Areas are saved by keys that don't
  depend on the data source: `c:` plus the ISO country code, `p:` plus the ISO province code,
  `h:` plus a past country's name. An OpenStreetMap provider in `areas.js` (beside
  `naturalEarth`) only has to give shapes with the same keys. Saved colours carry over.
