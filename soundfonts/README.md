# SoundFont assets

The development server and static build can index SoundFont assets for
synth experiments. Put `.sf2` files and `.zip` archives containing `.sf2`
files directly in `soundfonts/`.

```text
soundfonts/
  MyOrchestra.sf2
  RetroSynths.zip
```

| Server | How the app finds fonts |
| --- | --- |
| `npm start` | The local server lists matching files at `/soundfonts/manifest.json` when requested. Refresh the page after adding files. |
| `npm run build` | The build copies matching files to `_site/soundfonts/` and writes `_site/soundfonts/manifest.json`. Rebuild after changing the source folder. |

The browser player plays the uploaded recording or mix of stems directly.
It no longer downloads the SoundFont manifest or loads any synth engines.

Local `.sf2` and `.zip` files are gitignored. A static build copies matching
files present on the build machine as public assets.
