# Super Maudio World

Super Maudio World is an audio-driven rhythm side-scroller. Play a recording and watch Midio, Broshi, and Midasus perform through a Teton landscape shaped by the song. The browser analyzes the recording, builds the show, and plays the original mix. The cast moves automatically. Beat taps are optional.

[Play at supermaudio.com](https://supermaudio.com/)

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
- **Landscape and weather.** Playback builds a song-specific palette and effects on **The Range**, the Teton-based landscape. Songprint's harmonic measurements shape the silhouette and spacing of the mountain plates. Recording-level measurements guide cloud cover, wind, precipitation, and the moon's motion. Section and lyric analysis help vary the show across musical phrases.
- **Stage lighting.** Strong kicks light the stage beams and basin mist. Sustained energy brings out the aurora, while separate spectral bands light parts of the actual mountain crest. The lake catches the sun and moon, and strong landings send dust and light along the terrain. Reduced flash and the performance governor trim optional effects.
- **Rendering.** Canvas 2D composes the world and performers. `?renderer=webgl` enables a WebGL2 post-processing overlay with a Canvas fallback. `?dev=1` enables the backtick debug overlay and the `V` shortcut for the optional vision loop.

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
```

The build stages `index.html`, `src/`, and the SoundFont files and generated manifest under `_site/`. Serve `_site/` over HTTP to check the static output. The separate [`polygon/` workspace](polygon/README.md) has its own dependencies and build commands.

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

In the player, confirm the recording advances after analysis, the Teton stage renders, the seekbar works, and selecting the recording again starts a new session. Use **Timed lyric grounding off** to make the smoke check independent of LRCLIB. The WAV generator lets you exercise the same input path without relying on an external recording.

## Project layout

| Path | Role |
| --- | --- |
| `index.html`, `src/main.js`, `src/ui/` | Player bootstrap, file loading, playback and settings |
| `src/audio/`, `src/audio/songprint/`, `src/lyrics/` | Audio analysis, fingerprinting, and lyric grounding |
| `src/core/`, `src/sim/` | Note timeline, conductor, simulation, and choreography |
| `src/world/`, `src/render/` | Landscape, weather, lighting, and rendering |
| `test/`, `tools/` | Tests, fixtures, development server, and static build |

See [AGENTS.md](AGENTS.md) for repository guidance, [MIDIO_BEST.md](MIDIO_BEST.md) for the visual branch's history, and [the world design notes](docs/worlds.md) for the broader renderer catalog.
