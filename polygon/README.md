# Midio Polygon

Midio Polygon is a standalone crystal figure built as a particle lattice.
Delaunay facets shape its head, arms, and feet. XPBD constraints and Müller
shape matching give the body four material modes, and a built-in soundtrack
drives its choreography.

This TanStack Start app has its own dependencies, dev server, and build.
The repo root serves [Super Maudio World](../Readme.md).

## Run locally

Use Node.js 22.12+ and run these commands from the repo root.

```sh
cd polygon
npm ci
npm run dev
```

Open [localhost:8080](http://localhost:8080/) and select **Begin performance**
to start the soundtrack. To run both apps at once, start the root app on
another port with `npm start -- 8082` from the repo root.

| Control | Action |
| --- | --- |
| Drag a vertex | Pull the lattice |
| Space or tap the empty stage | Jump |
| 1–4 | Switch between Crystal, Visco, Shatter, and Swarm |
| M or Sound on/off | Toggle audio |
| I or Systems | Toggle the simulation panel |

## Build and checks

Run these commands in `polygon/`.

| Command | Purpose |
| --- | --- |
| `npm test` | Run the tooling, data, and auth unit tests |
| `npm run typecheck` | Check TypeScript |
| `npm run build:dev` | Build local preview output |
| `npm run preview` | Serve built output at `http://127.0.0.1:8081/` |
| `npm run build` | Build production output and run the migration script |

The migration script uses `DATABASE_URL` when configured. The checked-in
`.grok/app-env.json` disables sign-in for local runs. Explicit `VITE_`
environment variables take precedence over values in that file.

The lattice, rendering, soundtrack, and conductor are in [`src/lib/midio/`](src/lib/midio/).
The canvas, HUD, and controls are in [`src/components/`](src/components/).
