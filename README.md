# Atlas Maker (v1.1)

Live site: https://haekyoungkim0122-wq.github.io/atlas-maker/
The previous version, v1.0, is still at https://haekyoungkim0122-wq.github.io/atlas-maker/v1.0/ (its files are in `v1.0/`; it shares `data/` and `lib/`). It is also saved as the `v1.0` branch.

## What changed in v1.1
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
- `app.js`: everything the map does
- `lib/`: MapLibre GL JS (draws the globe) and topojson-client (reads the past-border files)
- `data/`: past borders for 49 years (3000 BC to 2010), the list of 7,342 places with population, mountain ranges, and world-scale land, lakes and rivers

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
