# Working on Midio Best

## Repository layout

- The root app is Super Maudio World, a static browser music visualizer. Start with `index.html` and `src/main.js` for input, playback, and UI. The main scene is Canvas 2D. The optional WebGL mode composites an overlay on a separate canvas.
- `src/audio/` analyzes recordings and runs Web Audio. `src/core/` contains the normalized note timeline, tempo map, and conductor. `src/sim/` consumes those events and updates the performers and directors. `src/world/` assembles the landscape, weather, and palettes. `src/render/` draws the composed frame.
- `polygon/` is a separate TanStack Start app with its own lockfile and runtime. Its tests also run in root CI. Keep changes inside the relevant app.
- `tools/serve.js` is the local development server, including the optional Soulseek bridge. The Pages site serves static assets. Exercise browser-only features without depending on the bridge or exposing local credentials or downloads.

## Music and rendering contracts

- Use the existing conductor timeline and heard audio clock for musical events, anticipation, and envelopes. Keep scene construction deterministic for the same recording and seed. Verify stateful changes on seek and song replacement as well as on first playback. `src/audio/Songprint.js` and `src/audio/songprint/` supply recording features used by terrain and weather.
- The normal upload flow uses The Range as the terrain base. Each song gets a generated palette and effects. `src/world/Worlds.js` registers the world implementations. Changes to a single terrain path belong in that world's drawing code. Shared effects belong in the common compositor or their existing effects modules.
- In The Range, `BiomeManager` places the sky and weather, then draws the photographic Teton terrain through `TetonRange.js`. Keep the moon opaque over deep-sky elements, the rim aligned behind the actual massif, and lake reflections inside the shoreline clip. Use the same resolved celestial position for light and reflections. `AlpineSkyLight.js` follows sustained musical energy. `StageAtmosphere.js` handles kick-led beams and basin mist.
- Leave Midio, Broshi, and Midasus readable against the scenery. Use the protected identity, hazard, and reward colors in `src/render/ColorLaw.js`. Keep the HUD above post-processing. Preserve canvas transforms, clipping, and incoming alpha with local state restoration, including on particle passes that already carry transition or weather suppression.
- For bright or rapid effects, reuse the reduced-flash helpers in `src/ui/Accessibility.js` and preserve the low-motion variant. Gate costly optional work through `PerfGovernor` and check 8-bit output. Preserve the existing foreground, sky, and ground coordinate spaces when the camera pulls back.

## Local checks

Use Node.js 24, which matches CI. Run from the repository root.

```sh
npm ci
npm ci --prefix polygon
npm test
npm run build
```

Root `npm test` discovers the Polygon TypeScript tests, so install both dependency trees before calling the full suite verified. Use `node --test test/<area>.test.js` for focused checks. If a visual change affects both the background and playback, relevant examples include `test/tetonRange.test.js`, `test/songprintWeather.test.js`, `test/particleField.test.js`, and `test/renderer.test.js`.

Serve the root app with `npm run dev` at `http://localhost:8080`. For a visual change, load a recording through **Browse files** or drag and drop. `node tools/gen-test-wav.mjs ../midio-smoke.wav 120 20` generates a fixture. Inspect representative quiet and loud sections, reduced-flash mode, and the 8-bit preset. If setup permits, compare the same song and timestamps before and after. Report browser errors, test failures, or coverage gaps with the result.

## GitHub Pages

- Keep the Pages source set to GitHub Actions. `.github/workflows/static.yml` stages `_site` and deploys pushes to `main` or manual runs. `npm run build` stages the browser runtime, site assets, and SoundFont manifest. The workflow adds `CNAME` and `.nojekyll`. Keep server code, test fixtures, credentials, and local music outside that publication.
- Keep Pages deployments serialized. Upload and deploy must use the same artifact name, with a unique name for each run attempt. Reruns retain the run ID and can still see a previous attempt's artifact. Wait for the current upload's ID to appear in Actions metadata before deploying. Check the run logs and live site for the intended commit.
