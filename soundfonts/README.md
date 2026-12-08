# SoundFont assets

This folder is the source for SoundFont discovery in the root Super Maudio
World app. It accepts `.sf2` files and `.zip` archives containing `.sf2` files.
Put each file directly in `soundfonts/`.

```text
soundfonts/
  MyOrchestra.sf2
  RetroSynths.zip
```

| Server | How the app finds fonts |
| --- | --- |
| `npm start` | The local server lists matching files at `/soundfonts/manifest.json` when requested. Refresh the page after adding files. |
| `npm run build` | The build copies matching files to `_site/soundfonts/` and writes `_site/soundfonts/manifest.json`. Rebuild after changing the source folder. |

The loader fetches the manifest in the background after Web Audio starts.
The current player outputs the uploaded recording or mixed stems, so loading
a SoundFont does not change the sound of those tracks. The app's file picker
is for music recordings.

Local `.sf2` and `.zip` files are gitignored. A static build copies matching
files present on the build machine as public assets.
