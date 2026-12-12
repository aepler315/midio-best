# Super Maudio World

[Run the player](Readme.md#play-a-song) · [Build the offline edition](Readme.md#build-and-deploy) · [Historical sources](#historical-sources) · [Playback checks](#playback-checks)

![The title screen with the three performers under a ringed crescent](docs/performance/title.webp)

A song supplies the score. The two runners take the left side of the runway while the star can lead them up and to the right. The camera leaves room for the next landing and pulls back for exchanges. The foreground stays clear through both the quiet introduction and the biggest chorus.

## Watch one passage change

These are browser captures from the same position in *Get Lucky* at 1:27. The base revision used photographic mountains, large numbers, and a bright flare over Midasus. The new frame separates the three colors and backs the star with a dark interior, even as it crosses the brightest line of the ridge.

| Before • `d4c8ba78` | Super Maudio World |
| --- | --- |
| ![Earlier cast against the photographic mountain](docs/performance/baseline.webp) | ![Distinct crystal, runner and star against the dancing ridge](docs/performance/restored.webp) |

## The score

| Performer | What to listen for | What to watch |
| --- | --- | --- |
| Midio | Articulated lead notes, pitch and accents | One closed faceted rim opens around the iris. The crystal pivots about its center, keeps thickness through a flip and sheds an outline and square trail. Its tip compresses into a ring on landing. |
| Broshi | Low attacks, gaps in the bass line and changes in pulse | The legs cycle continuously. Compression, stride length and bounding respond to bass, with a low shadow, warm motes and dust at contact. |
| Midasus | Held high notes and intervals across chords | The six-point body sweeps and dives with its orbiters. The star steers away from the projected lunar or solar disc and from the runners. |

`PerformanceScore.js` finds actual attacks for a takeoff and landing. Four well-spaced marks allow two passes. The lanes cross at the high part of each arc. A sparse passage can go by without a swap. The score reserves a separate leap at the climax and gives successive high-energy returns a higher shared arc. Each performer keeps its own trajectory.

| First exchange • *Get Lucky* at 0:11 | Celestial lights • 5:12 | Late return • 5:50 |
| --- | --- | --- |
| ![Broshi behind Midio after the pass](docs/performance/exchange.webp) | ![Fans of light over a landing ring](docs/performance/spots.webp) | ![Separated performers against the rising pink crest](docs/performance/late.webp) |

### Recording and clock

- The browser decodes the selected recording and plays its buffer at a constant master level. Visual cuts and the guessed last accent leave the recording intact through its tail. The published player excludes the old demo and synthesizers.
- For a stereo mix, seven bands, attack strength, pitch, sustained energy, key and changes in spectrum supply **estimated** parts. For a set of aligned stems, filenames and activity help cast the actual parts. A stereo file cannot guarantee isolated instruments.
- `OnsetDetector.js` measures the local pulse and corrects phase against attacks across the recording. `BeatGrid.js` follows the intervals between bars. Sparse or uncertain material can fall back to detected kicks. The simulation steps at 120 Hz against the audio clock, with output latency applied to heard events.
- The decoded PCM, sample rate and channel layout determine the default seed. `?seed=A3F0C12B` pins a world. A replay uses the same score. Cache version 3 rebuilds older analyses. A seek constructs a fresh scene and runs up to 1.2 seconds of lead-in so that a prior jump cannot leak into it. Particle histories can differ from uninterrupted playback.
- Section boundaries come from the analysis and optional timed lyrics. Within a section the seven-band ridge, slower space ridge, mirage, four mountain layers, moving beams and orbiters use independent clocks. The harmonic palette progresses across sections, including returns to the same key.

## Historical sources

The timecodes below are from the attached 1,108.9-second, 1280 x 720 recording of "Get Lucky." Times printed beside the version in the HUD refer to the position within a playback pass. The branch names identify snapshots, so a branch head can show effects that predate the branch.

| Build and reel time | Midio-5 reference | Where the behavior originates |
| --- | --- | --- |
| 62 / 4:17 | `claude/remove-listen-mode-bt-latency-dune` / [`2e19efba`](https://github.com/aepler315/Midio-5/commit/2e19efba) | The tip changed Listen mode and Bluetooth compensation. The crystal silhouette in meshes.js comes from bdc208e0 and 0d88f705. Broshi's segmented mesh and Midasus's hexagram and little stars come from 38445b27. GeoCrest, MountainChoreo and the horizon EQ supply the dancing range. |
| 63 / 4:22 | `claude/space-ridge-and-star-occlusion` / [`00a3af3d`](https://github.com/aepler315/Midio-5/commit/00a3af3d) | Parent 42ff5a8d places SpaceRidge behind the luminaries and softens it. The tip puts the deep sky behind a backed moon disc and retires constellation figures by fading. These changes merged together as 1d295855. |
| 64 / 4:27 | `claude/l3-alpine-flank` / [`4d31a603`](https://github.com/aepler315/Midio-5/commit/4d31a603) | SilhouetteGenerator selects the asymmetric horn and dip slope from RidgeShape for L3. The other layers retain their contrasting formation families. |
| 65 / 4:31 | `claude/fata-morgana-mirage` / [`59b745ce`](https://github.com/aepler315/Midio-5/commit/59b745ce) | FataMorgana defines a seeded shimmering range and its compressed echo. This snapshot declared `_drawMirage` twice in BiomeManager, so the later ground effect shadowed the horizon effect. The working split appears in 2ff6a4b5 (#234). |
| 75 / 5:12 | `fix/audit-hygiene-on-main` / [`5e2a9bb1`](https://github.com/aepler315/Midio-5/commit/5e2a9bb1) | This branch changed maintenance files only. LightRig (6714f966, bcfc6d02) fans beams from the celestial position, converges on Midio on a drop and eases back out. |
| 84 / 5:48-5:52 | `grok/world-quality-eval` / [`8f54a19a`](https://github.com/aepler315/Midio-5/commit/8f54a19a) / [PR 243](https://github.com/aepler315/Midio-5/pull/243) | The PR added an evaluation corpus. The image inherits RainbowBrush's world-locked squares (ccc6bf42), Broshi's comet motes (bb94df7a), Midasus's ribbon and orbiters, the tonic-driven spectrum (50bedf74, 01f6d815), scored terrain (70729ae6) and density-aware ridge envelope (513817d9). |
| 106 / 7:37-7:41 | `feat/world-rendering-correctness` / [`f94dbd39`](https://github.com/aepler315/Midio-5/commit/f94dbd39) / [PR 266](https://github.com/aepler315/Midio-5/pull/266) | Ground-pinned zoom and damping are older CameraDirector changes (55323c5f, a38f0539, 866b46e2). The crystal draw scale fell from 2.15 to 1.935 in 9f9529f4. Rings come from RippleFX (b2386373) and light-directed shadows from ContactShadow (6689ae43). The PR added supporting particle and bloom limits (b38e956c) and viewport-sensitive quality (18978031). |

At 7:37-7:40, Midio occupies roughly 10-16% of the screen width from the left, Broshi 31-40% and Midasus 37-49%. The runway sits around 78% of the frame height. These positions vary across the performance. At 7:38 Midasus briefly disappears from view. The new camera keeps the star in frame during ordinary play.

### Changes after reviewing the reel

| Reel time | Finding | Treatment |
| --- | --- | --- |
| 6:36 | The celestial glow swallows the star | Project the light into the cast’s coordinates, protect a margin and cap bloom. |
| 8:40 | Intersecting prisms obscure the original silhouette | Interpolate one cut. Age and distance tests limit the wake to three thin outlines. |
| 9:50–10:30 | Snow and mountain photography draw focus away from the cast | Use contrasting profiles, restrained edge lighting and a refracted horizon. Keep shoreline residents and permanent boats off the stage. |
| 17:44 | The cast grows too large to follow | Use #106’s crystal scale and a separate, ground-pinned cast transform. The sky can travel farther during a pullback. |

## Playback checks

| Quiet • *Stairway to Heaven* at 0:06 | Energy • *Faded* at 1:00 | Guitar solo • *Stairway to Heaven* at 6:25 |
| --- | --- | --- |
| ![Still moving through a quiet passage](docs/performance/quiet.webp) | ![Distinct silhouettes under a rose ridge](docs/performance/ensemble.webp) | ![Light over a launch and receding rings](docs/performance/solo.webp) |

![Midio reaching the high point of a launch in Faded while Midasus stays clear of the moon and Broshi holds the runway](docs/performance/vault.webp)

*Faded* at 2:07. The camera follows the high arc while keeping the runway and the airborne star in view.

The browser tests exercised the file picker, offline analysis, playback, pause, resume, stop, fullscreen, a backward seek while paused, reduced flash and the 320 × 180 preset. A repeated load of *Uprising* matched the first run’s event count, score and seed. Replacing it with *Street Spirit (Fade Out)* changed the seed. Captures contain no audio.

`npm test` on Node 24 ran 2,450 tests. 2,446 passed and four optional Polygon checks skipped because their supporting documents were absent. Both the static site and standalone HTML built successfully.

### Timing and framing

The runs below used Chromium on Windows with accelerated Canvas 2D and an RTX 3060, a 1280 × 720 viewport and the adaptive 1080p preset. Frames count completed game draws during the measured portion of each run. Capturing PNGs and other workloads can affect these figures. A 60 FPS target does not imply continuous native 1080p playback.

| Recording | Run | Draws | Mean FPS | Closest pair | Closest star to sun or moon |
| --- | --- | ---: | ---: | ---: | ---: |
| *Get Lucky* | Full integration run, before the last performance pass | 20,055 | 55.1 | 146 px | 82 px |
| *Faded* | Final offline build | 10,258 | 54.4 | 145 px | 82 px |

The distances above use estimated body centers on the logical 1280 × 720 stage. The final column measures from Midasus’s center to the visible disc’s edge. These checks supplement visual inspection and do not measure individual trail particles or prove sample-accurate audio output.

### Repeat the browser check

After installing dependencies, run `npx playwright install chromium` and `npm start`. Supply a local recording that extends beyond the last requested timestamp.

```sh
node tools/smoke-performance.mjs http://localhost:8080 ../shots ./track.flac 6,35,65 1080
```

Set `CONTINUOUS=1` to play from the beginning and save timing and separation data. Add `COMPLETE=1` when the last requested frame is within 30 seconds of the end to check completion and same-seed replay. `CONTROLS=1` tests fullscreen and repeatable paused seeks. `REDUCED=1` toggles reduced flash. `RELOAD` accepts another recording’s path to test cached replay and a track change. For the standalone build use its absolute `file:` URL with `OFFLINE=1`.
