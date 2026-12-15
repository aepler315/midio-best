# Super Maudio World

Super Maudio World is an audio-driven rhythm side-scroller. Play a recording and watch Midio, Broshi, and Midasus perform on a luminous geometric stage shaped by the song. The browser analyzes the recording, builds the show, and plays the original mix. The cast moves automatically. Beat taps are optional.

[Play at supermaudio.com](https://supermaudio.com/) · [See the performance and historical sources](MIDIO_BEST.md)

![Three wireframe performers in flight over a violet runway](docs/performance/ensemble.webp)

## Play a song

1. Drop a recording onto the page or choose **Browse files**. MP3, WAV, FLAC, Ogg, M4A, and AAC work when the browser can decode the file's codec.
2. Select multiple audio files together when they are stems of the **same song**. The files are mixed into one recording for playback. The engine uses filenames such as `bass.wav`, `piano.wav`, and `lead.wav`, along with each stem's activity, to cast the performers.
3. Playback starts automatically after analysis. Drop another recording during playback to replace it, or use **Stop** to return to the title screen.

**Timed lyric grounding** uses track metadata to look up lyrics in LRCLIB. Matched lyrics help place verses and choruses and shape the visuals. Turn it off on the title screen to skip the lookup. Timing, pitch, and Songprint analysis run in the browser. A repeat play can reuse the cached timeline while still analyzing the current recording for its Songprint.

### Playback controls

| Control | Action |
| --- | --- |
| Pause, Stop, Fullscreen | Control playback from the HUD |
| Mountain seekbar | Seek to a point in the song and inspect song sections |
| `F` / `J` | Tap along with low / high percussion to help calibrate sync |
| **Sync** / `C` | Open guided tap calibration |
| **BT +30ms** | Apply an extra 30 ms of visual delay for Bluetooth output |
| `R` | Toggle reduced flash. The initial default follows the system's reduced-motion preference |
| `P` | Show or hide the FPS readout |
| `F3` | Toggle song-section labels on the seekbar |

The **Stage** setting changes the internal render resolution. It defaults to 1080p at 60 fps. Use the 30 fps cap or a lower resolution to reduce rendering load. **8-bit** uses a 320 × 180 render buffer, nearest-neighbor scaling, and fewer effects. **8-bit intensive** adds a dithered 256-color palette pass. At the end of a song, replay the same seed or choose a new one. When the filmstrip has captured highlights, you can open and download the stills.

## How the show follows the music

- **Analysis and casting.** The audio pipeline separates the mix into seven frequency bands and estimates onsets, tempo, downbeats, pitch, and harmony. Bass parts favor Broshi, clean melodies favor Midasus, and lead parts favor Midio. The conductor schedules moves against the audio clock so their accents land with the recording. Low-confidence tempo estimates fall back to kick-driven timing.
- **The trio.** Lead attacks open Midio’s facets. Low notes change Broshi’s stride and launch bounds. Harmony and held tones steer Midasus and the satellites. The score reserves room for exchanges and brings the trio together at returning choruses and the song’s apex.
- **Landscape and weather.** Four parallax ranges, a dancing seven-band horizon, a second celestial ridge and a refracted mirage move at different rates. Songprint, the current key and section changes guide the light and weather.
- **Stage lighting.** A backed moon occludes the starfield. Beams follow the cast from the celestial anchor. Contact shadows, dust, landing rings and reflected light tie both runners to the runway. Adaptive rendering reduces optional passes and backing resolution under load.
- **Searchlights.** The pair behind the ridges leans toward the louder side of the midrange (180–4,500 Hz). When the channels carry different material, the beams open outward. Short-lived spectral changes narrow each beam, including on mono recordings. Songprint smooths these cues over phrases while kicks keep their own quick accents. Reduced flash holds the pair steady and the 8-bit presets omit it.
- **Light handoffs.** In The Range, a faceted arch opens over center stage, the searchlights cross the sky, and two folded fans frame the sides. They take turns leading as the spectrum grows denser, wider or brighter. Each facet follows one of eight frequency regions, its stereo balance and its level about 280 ms earlier. A separate kick accent can cut through a handoff. Reduced flash and 8-bit skip the moving facets.
- **Rendering.** Canvas 2D composes the world and performers. `?renderer=webgl` enables a WebGL2 post-processing overlay with a Canvas fallback. `?dev=1` enables the backtick debug overlay and the `V` shortcut for the optional vision loop.

The handoffs adapt Counterform’s Prism Iris and Stereo Loom to the stage. Songprint uses its existing 24 bands every 93 ms to measure spectral entropy and centroid. Those two features contribute 46% and 22% of the lighting signal, respectively, and stereo spread contributes 32%. A 450 ms smoother and the recording’s active thirds set the transitions. At any moment, the three lead weights sum to one. The mix level scales their output together. Seeking samples the same precomputed cues from the recording’s trimmed timeline.

## Run locally

Use Node.js 24, the version used by CI. Run these commands from the repository root.

```sh
npm ci
npm start
```

Open [http://localhost:8080](http://localhost:8080) and choose a recording. To use another port, run `npm start -- 8081`.

The local Node server also exposes the development music bridge under `/api/soulseek/*`. See the [local bridge API](docs/soulseek.md#api-surface) and the [SoundFont manifest notes](soundfonts/README.md).

## Build and deploy

```sh
npm run build
npm run build:portable
```

Open `_portable/Super-Maudio-World.html` directly in a current browser to play offline. The single file contains both analysis workers. It starts with lyric lookup off and includes no music. On either build, the decoded recording determines the default seed. Add `?seed=A3F0C12B` to pin one.

The static build stages `index.html`, the browser runtime and the generated SoundFont manifest under `_site/`. It excludes the legacy demo, synthesis modules and photographic terrain. Serve `_site/` over HTTP to check the static output. The separate [`polygon/` workspace](polygon/README.md) has its own dependencies and build commands.

GitHub Pages publishes [supermaudio.com](https://supermaudio.com/) from **GitHub Actions**. The [Pages workflow](.github/workflows/static.yml) runs on pushes to `main` or via manual dispatch. It adds `CNAME` and `.nojekyll` to the staged directory, uploads one artifact per run attempt, waits for the uploaded ID to be visible, then deploys that artifact. Keep the publishing source set to GitHub Actions and the upload pointed at `_site/`.

After deployment, check the workflow result and load the live homepage, a runtime asset such as `/src/main.js`, and `/soundfonts/manifest.json`. A repository-only file such as `/tools/build-site.mjs` should return HTTP 404.

## Test

Run the full suite with both dependency sets installed, as CI does.

```sh
npm ci
npm ci --prefix polygon
npm test
```

For the player tests alone, run `node --test "test/**/*.test.*"`. For a browser smoke check, generate a WAV and open it from the actual file picker.

```sh
node tools/gen-test-wav.mjs ../midio-smoke.wav 120 20
npm start
```

In the player, confirm the recording advances after analysis, the geometric ridges and all three performers render, the seekbar works, and selecting the recording again starts a new session. Use **Timed lyric grounding off** to make the smoke check independent of LRCLIB. The WAV generator lets you exercise the same input path without relying on an external recording.

## Project layout

| Path | Role |
| --- | --- |
| `index.html`, `src/main.js`, `src/ui/` | Player bootstrap, file loading, playback and settings |
| `src/audio/`, `src/audio/songprint/`, `src/lyrics/` | Audio analysis, fingerprinting, and lyric grounding |
| `src/core/`, `src/sim/` | Note timeline, conductor, simulation, and choreography |
| `src/world/`, `src/render/` | Landscape, weather, lighting, and rendering |
| `test/`, `tools/` | Tests, fixtures, development server, and static build |

See [AGENTS.md](AGENTS.md) for repository guidance, [MIDIO_BEST.md](MIDIO_BEST.md) for the visual branch's history, and [the world design notes](docs/worlds.md) for the broader renderer catalog.
