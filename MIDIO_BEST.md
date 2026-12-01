# Midio Best

`midio-best` is a best-of build cut from the version history shown in
`../midio.mp4`. It keeps the version of each visual element that read best on
screen, then puts those versions back together on one coherent base.

The video is 255 versions, oldest to newest, 4–5 seconds each. The version HUD
gives the branch, date, song window, and `N/255` counter. The selections below
are all in the stylized alpine suite around **6:11–6:26** (versions 62–65),
because that is the last stretch where all three characters, the dancing ridge,
the space ridge, the parallax ranges, and the fata morgana can share a frame
without one of them disappearing.

## Element picks

| Element | Peak in the video | Version | Source | Why this one |
| --- | --- | --- | --- | --- |
| Midio | 6:11.5 (371.5 s) | 62/255 | `claude/remove-listen-mode-bt-latency-dune` (`2e19efba`) | Largest, clearest multi-layer body; reads as a silhouette against the ridge instead of dissolving into the glow. |
| Broshi | 6:11.5 (371.5 s) | 62/255 | same | Clean coral ground-raptor silhouette, fully inside frame at screen right, not clipped by the ridge. |
| Midasus | 6:16.5 (376.5 s) | 63/255 | `claude/space-ridge-and-star-occlusion` (`00a3af3d`) | The green six-point sky figure and its orbiters sit entirely in the open sky; the moon’s opaque disc keeps her from being lost in the celestial. |
| Dancing ridge | 6:11.5 (371.5 s) | 62/255 | `2e19efba` | Broadest luminous crest with the strongest musical undulation; the later realistic ridges (v142/v153) are cleaner lines but the trio is gone. |
| Space ridge | 6:16.5 (376.5 s) | 63/255 | `00a3af3d` | The draw-order fix puts the ridge and constellations behind the moon, and retires constellation figures by fading instead of popping. |
| Parallax mountains | 6:21.0 (381.0 s) | 64/255 | `claude/l3-alpine-flank` (`4d31a603`) | L3 becomes a true alpine flank (concave horn + convex dip slope) instead of another plateau stack; the four depth layers stop reading as one mountain repeated. |
| Fata morgana | 6:26.0 (386.0 s) | 65/255 | `claude/fata-morgana-mirage` (`59b745ce`) | Pale, jagged far-horizon range with a slow shimmer and a squashed inferior echo. Kept at its original low alpha: it adds distance without competing with the dancing ridge. |

## What remains, and what does not

**Kept:** all three characters (required), the dancing ridge, the space ridge,
the parallax mountains, and the fata morgana.

**Not carried over:** the later realistic-era peaks (`v142` dancing-ridge
glory, `v153` confident dancing ridge, `v236` restored shore residents,
`v248` bluehour rescue). They are sharper individual landscapes, but they
belong to the Range v2 terrain era: the trio is tiny, oversized, or absent,
and the stylized sky that holds the space ridge and fata morgana is gone.
Putting those foregrounds together with the stylized cast would be a renderer
transplant, not a version pick.

The fata morgana stays deliberately quiet. At 0.10–0.20 alpha it sits behind
the dancing ridge and only reads when the camera opens the horizon; raising it
to hero brightness would put two bright horizons in the same band and cost the
dancing ridge its silhouette. This is the version that complements the screen
instead of crowding it.

## Other recurring elements

The named elements are not the whole reel. These also appear across the
timeline and were considered:

- **Ocean and far shore** (v62–v65, then the Range v2 coast): kept as the
  supporting floor for the fata morgana; the v65 far-shore version is the one
  the mirage is anchored to.
- **Starfield and constellations** (v63): kept. The v63 fade/occlusion pass is
  the cleanest sky in the reel; figures behind the moon stay behind it.
- **Sun and moon** (v63): kept with the opaque moon backing. The moon is the
  anchor the space ridge and Midasus are composed around.
- **Cast orbiters and particles** (v62): kept. They are the visual bridge
  between the characters and the ridge.
- **Monolith** (later stylized versions): not kept. It adds a second vertical
  hero and competes with Midio for the center of the frame.
- **Sailboat and shore residents** (v236/v248, Range v2 coast): not kept. They
  belong to the realistic era and pull the composition away from the ridge
  stack and the trio.
- **Weather** (rain, snow, embers): kept only through the existing ambient
  particle system, at the v62 level. A heavier weather pass would veil the
  dancing ridge's crest.

## Build

- Base: `2e19efba` (v62, the frame where the trio and dancing ridge peak).
- `5d7f724c` — L3 alpine flank (v64).
- `239f0707` — space-ridge draw order, constellation fade, opaque moon backing (v63).
- `cf906ceb` — fata morgana range at the far shore (v65).

The only merge resolution was in `BiomeManager.draw()`: the base had already
moved the deep-sky block ahead of the celestial, so the space ridge was moved
into that block rather than duplicated after the mandala. The resulting order
is: sky → deep sky / constellations / Midasus voyage / space ridge → sun/moon
(with opaque backing) → mandala/ribbon → far shore → fata morgana → ocean →
dancing ridge → parallax ranges → cast.

## Verification

- Focused tests: 40/40 pass (`fataMorgana`, `constellationWeaver`,
  `spaceRidge`, `silhouetteAlpine`).
- Full `npm test`: 2317 pass, 4 skipped, 2 failures. Both failures are the
  vendored `polygon/` TypeScript tests (`app-data.test.ts`,
  `gate-identity.test.ts`), not Midio runtime or visual tests.
- Browser capture at 1280×720 with the synthetic 60 s fixture: world boots,
  all three characters render, and the dancing ridge / space ridge / parallax
  stack / mirage draw path run without page errors.
- Evidence: `.smoke/best/` (frames, seed shots, capture scripts). Not committed.

## Run

```sh
cd V:\Development\midio-best
npm ci --no-fund
npm run dev        # http://localhost:8080
```

Then drop a song on the title screen. The build uses the same upload/analysis
path as the main app; no special flags.

## Provenance

This folder is a git worktree of `V:\Development\midio` on branch
`midio-best`. Run `git log --oneline -4` here to see the four picked commits.
The worktree shares the main repository’s object store; the app itself is
self-contained after `npm ci`.
