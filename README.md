# Atlas Maker (v3.0)

Live site: https://haekyoungkim0122-wq.github.io/atlas-maker/
Earlier versions are still online: v1.1 at https://haekyoungkim0122-wq.github.io/atlas-maker/v1.1/ (files in `v1.1/`) and v1.0 at https://haekyoungkim0122-wq.github.io/atlas-maker/v1.0/ (files in `v1.0/`). Both share `data/` and `lib/`.

## What changed in v3.0
- **Lines and shapes you can edit.** The Line tool draws smooth curves through as many points as you click (each join stays smooth by itself); drag while clicking to pull out handles, like a vector editor. The Shape tool does the same and closes into a filled shape. Select one to drag its points and handles, add a point by clicking the line, double-click a point for a sharp corner, Alt+drag a handle to bend one side only.
- **Straight pieces follow the shortest route over the globe** (a great circle), like flight paths.
- **Countries tool:** click a country, a province or state, or a past country to give it a fill colour and its own outline. Past countries keep their colour in every year. Shapes from Natural Earth (`data/areas/`).
- **Undo and redo for every change** (Ctrl+Z, Ctrl+Y, or the arrows in the toolbar).
- The soft band behind country borders now has its own colour in the border style editor.
- Snapping: a point jumps to a labelled place only when the mouse is on its icon or within 4 pixels of the icon's edge, measured from the place's coordinates (labels no longer pull).
- Several countries, provinces or past countries styled together become one joined shape: one fill, and an outline only around the outside. "Split apart" separates them again.
- Places → "Add a place by latitude and longitude": it behaves like a place added from search (label, icon, group).
- Old maps open with their lines and curved lines turned into editable lines.
- The drawing code is split into small files in `js/`; see `js/README.md` for how they fit together and where planned upgrades go.

## What changed in v1.1 (kept at /v1.1/)
- Opens on a clean map titled "My Map": today's country borders and names, every other layer off.
- Tidier layers panel: one switch per layer, click a layer's name to fold it, options appear only when ticked, and icon buttons on the right open small editors.
- Borders: Countries and Provinces and states, each with a line-style button (colour, style, width) and an "Aa" names button.
- Mountain ranges: "Show only my chosen mountain ranges".
- Places: "by population" (over N), "Capitals", "Major Cities", each with its own icon; your own place groups, each with its own icon and text style, named in the legend automatically.
- Line and icon editors with a shared colour memory: your own colours replace red, then green, blue and white (saved with the map).
- Toolbar: the style row is gone; "Curved Line"; lines snap to labelled places (hold Alt to stop snapping).
- Ctrl+click selects several things of the same kind to edit together. Pins show their latitude and longitude.
- A "?" button explains where each layer's features come from and what the zoom number means.
- Fixes: a pale strip of sea across South America at zoom 2 to 3 (the zoomed-out sea is now cut into 10° squares); duplicate labels like Ürümqi and Urumqi (OpenStreetMap towns already shown from your list are skipped); search ignores accents; Major Cities now include the world's top cities (Tokyo, Paris, London and others had a wrong rank).

# Atlas Maker (v0.2, globe version)

A map maker for history and geography. You turn and zoom a globe, choose what appears, and export a picture.

## What changed from v0.1
- The map is a globe (MapLibre GL JS). Drag it so any ocean or the Arctic sits in the middle, and zoom from the whole world down to a single valley. The Area dropdown and the three flat projections are gone.
- Detail sharpens as you zoom. Coastlines, rivers, lakes, borders, roads and place names come from OpenStreetMap through OpenFreeMap's free map tiles, so they're downloaded piece by piece as you move.
- Terrain: hill shading, colours by height and optional 3D mountains, from AWS Terrain Tiles (free elevation data).
- Search for any place in the world (OpenStreetMap's Nominatim search), for example Waterloo in Belgium.
- Labels in English, Korean or Local (each place in its own language and script). Seas, mountain ranges and past countries stay in English in Local mode.

## Files (all at the top of this repository)
- `index.html`: the page layout
- `styles.css`: the look (white, green, Inter font)
- `app.js`: the page and the map
- `js/`: drawing, editing, undo and country colouring (see `js/README.md`)
- `lib/`: MapLibre GL JS (draws the globe) and topojson-client (reads the past-border files)
- `data/`: past borders for 49 years (3000 BC to 2010), the list of 7,342 places with population, mountain ranges, world-scale land, lakes and rivers, and `areas/` (Natural Earth country shapes, and province shapes in one file per country)

## Needs the internet
The map pieces, terrain and search come from free online services while you use the site:
- tiles.openfreemap.org (map detail and label fonts)
- s3.amazonaws.com (terrain heights)
- nominatim.openstreetmap.org (searching for places; at most one search a second)

## The public website (GitHub Pages)
This repository is set up so GitHub can host it as a website for free:
1. On GitHub, open the repository, then Settings, then Pages.
2. Under "Build and deployment", set Source to "Deploy from a branch", Branch to `main` and folder to `/ (root)`, then Save.
3. After a minute or two the address appears at the top of that page: https://haekyoungkim0122-wq.github.io/atlas-maker/

Every change pushed to `main` updates the website automatically.

## Run it on your own computer
Opening index.html by double-clicking won't work, because browsers block a page that is opened that way from loading its files. Instead:
1. Open a terminal in this folder.
2. Run `python -m http.server 8000`.
3. Open http://localhost:8000.

## Data credits
- © OpenStreetMap contributors, OpenMapTiles, served by OpenFreeMap
- Natural Earth (public domain)
- historical-basemaps by aourednik (GPL-3): past borders, approximate
- Mapzen / AWS Terrain Tiles
