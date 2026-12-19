<div align="center">

# Freiburg im Breisgau in 3D

**An interactive, free-roam 3D city tour built in the browser from real municipal LoD2 building data, OpenStreetMap vectors, and Black Forest elevation.**

Explore the medieval Old Town, trace the narrow stone-lined **Bächle** canals, switch between golden afternoon sun and night lighting, click any 3D building to inspect its story, or roam freely from the **Freiburger Münster** out to **StuSie**, **Vauban**, **Technische Fakultät**, **Flugplatz Freiburg**, and the **Schlossberg**.

[![Live Demo](https://img.shields.io/badge/Live%20Demo-freiburgin3d.workers.dev-df6946?style=flat-square&logo=cloudflare&logoColor=white)](https://freiburgin3d.mendirattarav.workers.dev/)
![Three.js](https://img.shields.io/badge/Three.js-0.170-191714?style=flat-square&logo=three.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-1d5da8?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-df6946?style=flat-square&logo=vite&logoColor=white)
![Static Deploy](https://img.shields.io/badge/Hosting-Cloudflare%20%7C%20Zero%20Backend-f38020?style=flat-square&logo=cloudflare&logoColor=white)
![Open Data](https://img.shields.io/badge/Data-City%20of%20Freiburg%20%C2%B7%20OSM-157347?style=flat-square)

<br />

**[Launch Live Tour → freiburgin3d.mendirattarav.workers.dev](https://freiburgin3d.mendirattarav.workers.dev/)**

<br />

<img src="docs/screenshots/hero-overview.jpg" alt="Freiburg im Breisgau 3D overview looking toward the Münster and Black Forest hills" width="100%" />

<sub>*48°00′N 07°51′E · Baden-Württemberg — 9.6 km × 9.0 km urban LoD2 coverage surrounded by Black Forest terrain.*</sub>

</div>

---

## Visual Tour

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/freiburg-basin.jpg" alt="Wide basin panorama showing Freiburg and the Black Forest ridge" width="100%" />
      <br /><sub><b>Basin-Wide Free-Roam</b> — Zoom out across the entire Freiburg valley and Black Forest.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/freiburg-night.jpg" alt="Freiburg im Breisgau illuminated at night" width="100%" />
      <br /><sub><b>Day &amp; Night Lighting</b> — Switch instantly to twilight skies, lit windows, and warm streetlamp pools.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/minster-day.jpg" alt="Close-up of Freiburger Münster Gothic spire" width="100%" />
      <br /><sub><b>Freiburger Münster</b> — Bespoke 116 m red-sandstone Gothic spire and surrounding Altstadt.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/stusie-seepark.jpg" alt="StuSie student village beside Seepark and Flückigersee" width="100%" />
      <br /><sub><b>StuSie &amp; Seepark</b> — Student housing village overlooking Flückigersee and west Freiburg.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/vag-tram.jpg" alt="Static articulated VAG Freiburg tram showing glowing LED route headsign" width="68%" />
  <br /><sub><b>Static VAG Freiburg Trams</b> — Articulated 4-segment trams placed across every corridor with front LED route displays.</sub>
</p>

> *Screenshots captured during development across desktop renders; the latest live build features the streamlined floating bottom-center dock, `Barlow` architectural typography, draggable story card, and narrow 3D stone-lined Bächle canals.*

---

## What It Does

**Freiburg in 3D** turns open civic geodata into a fast, zero-backend WebGL experience anyone can open on a laptop or desktop browser:

- **Real Architecture & Terrain** — Combines the City of Freiburg's official LoD2 3D building chunks (`dl-de/by-2-0`), OpenStreetMap roads/rails/waterways, and Mapzen/AWS Terrarium elevation data into a continuous 3D city model.
- **Unrestricted Free-Roam + Guided Tour** — Pan freely across the map (`Pan Map` default), tilt and orbit in 3D (`Orbit 3D` or right-drag/`Shift`), fly with `WASD`, click any 3D building to inspect its architecture, or launch the 20-stop automated tour.
- **Day & Night Atmosphere** — Astronomical `SunCalc` sunlight for afternoon daylight (`16:00`) and a crisp twilight-night view (`21:30`) with emissive windows, streetlamp pools, and floodlit landmarks.
- **Local Freiburg Details**
  - Narrow **3D stone-lined Bächle canals** (`1.15 m` cobblestone curb framing a `0.42 m` water stream) with a toggleable **Glow Bächle** mode.
  - Up to **110 static articulated VAG trams** across downtown hubs and suburban routes with legible front LED destination boards (`1 Littenweiler`, `1 Landwasser`, `1 Hauptbahnhof`, `2 Günterstal`, `2 Zähringen`, `3 Vauban`, `4 Messe · Tech. Fak.`, `5 Rieselfeld`).
  - **6 static ICE / DB passenger trains** on parallel tracks at **Freiburg Hauptbahnhof**.
  - **6 static aircraft** parked on the apron and Runway `16/34` at **Flugplatz Freiburg (`EDTF`)**.
  - Static instanced cyclists, cars, and pedestrians distributed across Altstadt plazas, campuses, Seepark, Vauban, and Schlossberg paths.
- **20 Curated Places** — Filterable by **All**, **Landmarks**, **Uni & Dorms**, and **Mensas**:
  - **Landmarks:** Overview, Freiburger Münster, Bächle, Hauptbahnhof, Konzerthaus, Colombischlössle, Theater Freiburg (Stadttheater), Martinstor, Schwabentor, Schlossberg, Flugplatz Freiburg.
  - **University & Student Dorms:** University of Freiburg (Central & UB), Technische Fakultät (Engineering Campus), StuSie Student Village, Vauban & Studentendorf.
  - **SWFR Mensas:** Mensa Rempartstraße, Mensa Institutsviertel, Mensa Flugplatz, Mensa Littenweiler, MusiKantine.
- **Shareable Camera Links & Built-In Showcase Loop** — Copy exact camera viewpoints via `#mode=...&eye=...&at=...` links, or open `/?showcase=1` to run the clean UI-free cinematic camera loop.

---

## Controls

| Action | Input |
| :--- | :--- |
| **Pan across the map** | Left-drag (in **Pan Map** mode) |
| **Orbit & tilt in 3D** | Right-drag, hold `Shift` + drag, or switch to **Orbit 3D** |
| **Zoom in / out** | Mouse wheel / trackpad pinch |
| **Free-fly camera** | `W` `A` `S` `D` (or Arrow keys), `Q` / `E` for vertical |
| **Inspect any building** | Click directly on a 3D building or map pin |
| **Move the story card** | Drag the card's header grip (`⋮⋮`) anywhere on screen |
| **Quick help** | Click **`? Guide`** in the top-right bar |

---

## Performance & Architecture

Built to feel light and smooth on everyday laptops:

- **Preloaded Static Assets (`~16 MB` total):** All 9 gzip-compressed LoD2 building chunks (`buildings-0..8.bin.gz`), `terrain.bin.gz`, and `city.json.gz` load concurrently behind the loading curtain via a Web Worker (`fflate`) so panning never hitches on mid-flight streaming.
- **Zero Per-Frame Simulation:** Trams, ICE trains, planes, cyclists, cars, and pedestrians are pre-placed once as static `InstancedMesh`es (`0 ms` CPU simulation overhead per frame).
- **Frozen Directional Shadows:** Shadows render once at startup (and on Day/Night switches) using a `2048` (`lite: 1024`) `PCFShadowMap` instead of redrawing on every pan.
- **Smart Capping & BVH Picking:** Capped `devicePixelRatio` (`1.35` desktop / `1.05` lite), dirty-checked DOM pin updates (`lastLabelKey`), strict terrain-hugging ground-floor clamping, and sub-millisecond raycasting via `three-mesh-bvh`.
- **Clean Typography & Floating HUD:** `Barlow Semi Condensed`, `Barlow`, and `JetBrains Mono` in a frosted bottom-center dock, bare sky-floating masthead, and draggable story card.

---

## Project Structure

```text
├── index.html                  # App shell, floating masthead, dock, guide & card markup
├── package.json                # Scripts & dependencies (Three.js, Vite, TypeScript)
├── public/data/                # Pre-built terrain.bin.gz, city.json.gz & building chunks
├── docs/screenshots/           # Optimized README screenshots
├── src/
│   ├── main.ts                 # Renderer setup, preloading, loop & click-to-inspect
│   ├── atmosphere/
│   │   └── atmosphere.ts       # Rayleigh sky dome, SunCalc Day/Night lighting & static shadows
│   ├── core/
│   │   ├── buildings.ts        # LoD2 chunk loading, landmark filtering & BVH raycasting
│   │   ├── camera.ts           # Free-roam camera-controls, drag modes & terrain floor clamp
│   │   ├── decompress.worker.ts# Background gzip decompression worker (fflate)
│   │   ├── loader.ts           # Asset & manifest fetching
│   │   └── terrain.ts          # Terrain grid, water/lamp canvases & 3D stone Bächle canals
│   ├── landmarks/
│   │   └── landmarks.ts        # Bespoke architectural sculptures (Münster, gates, UB, etc.)
│   ├── shaders/
│   │   └── facades.ts          # Procedural roof, window, brick & night-window shaders
│   ├── simulation/
│   │   ├── details.ts          # Instanced trees & rooftop detail
│   │   └── traffic.ts          # Static VAG trams + LED signs, ICE trains, planes & people
│   ├── styles/
│   │   └── main.css            # Floating smoked-glass dock, pins, card & responsive styles
│   ├── tour/
│   │   ├── guide.ts            # Guided tour state machine & building info cards
│   │   ├── places.ts           # 20 curated landmarks, campuses, dorms & SWFR Mensas
│   │   └── showcase.ts         # Cinematic multi-shot showcase & offline 1080p60 MP4 export
│   ├── types/
│   │   └── city.ts             # Shared TypeScript interfaces & uniform types
│   └── ui/
│       └── hud.ts              # Dock, filters, scroll arrows, guide popover & draggable card
└── tools/                      # Data ETL pipeline scripts
```

---

## Run Locally

**Requirements:** Node.js 18+

```bash
git clone https://github.com/aravmendiratta/freiburg-3d.git
cd freiburg-3d
npm install
npm run dev
```

Build and preview the production bundle:

```bash
npm run typecheck
npm run build
npm run preview
```

### Deploy for Free (Zero Cold Starts)

The production build (`dist/`, `~16 MB`, largest file `3.97 MB`) is 100% static with no backend server, so it **never sleeps**:

- **Cloudflare Workers & Pages (Recommended):** Unlimited bandwidth on the free tier. Connect this GitHub repo with build command `npm run build` and output directory `dist`, or upload `dist/` directly via the Cloudflare dashboard.
- **Vercel / Netlify / GitHub Pages:** All work out of the box as static Vite builds.

---

## Data & Credits

- **3D Buildings & Municipal Data:** © [City of Freiburg im Breisgau](https://www.freiburg.de) ([dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0))
- **Map, Transit, Waterway & Campus Data:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
- **Campus & Mensa Information:** [Studierendenwerk Freiburg (SWFR)](https://www.swfr.de)
- **Elevation Data:** Mapzen / AWS Open Data Terrarium Tiles
- **Core Libraries:** [Three.js](https://threejs.org/), [camera-controls](https://github.com/yomotsu/camera-controls), [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh), [SunCalc](https://github.com/mourner/suncalc), [fflate](https://github.com/101arrowz/fflate), [mp4-muxer](https://github.com/Vanilagy/mp4-muxer)

---

<div align="center">
  <sub>Built by <b>Arav Mendiratta</b> · Freiburg im Breisgau</sub>
</div>
