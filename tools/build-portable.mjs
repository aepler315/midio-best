// A double-clickable performance for offline playback. Build workers
// separately so both analyses still run off the main thread under file://.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
async function bundle(file, define = {}) {
  const result = await build({
    absWorkingDir: root, entryPoints: [file], bundle: true, minify: true,
    format: 'esm', target: 'es2022', write: false, define,
  });
  return result.outputFiles[0].text;
}
const [html, css, icon, timeline, songprint, player] = await Promise.all([
  read('index.html'), read('src/ui/style.css'), read('src/ui/brand/icon.svg'),
  bundle('src/audio/timeline-worker.js'), bundle('src/audio/songprint/worker.js'),
  bundle('src/main.js', {
    __TIMELINE_WORKER__: 'timelineWorkerURL',
    __SONGPRINT_WORKER__: 'songprintWorkerURL',
  }),
]);
const bootstrap = [
  'const workerURL = code => URL.createObjectURL(new Blob([code], {type: "text/javascript"}));',
  'const timelineWorkerURL = workerURL(' + JSON.stringify(timeline) + ');',
  'const songprintWorkerURL = workerURL(' + JSON.stringify(songprint) + ');',
  player,
].join('\n').replace(/<\/script/gi, '<\\/script');
const output = html
  .replace(/<link rel="(?:icon|apple-touch-icon)"[^>]*>/g, '')
  .replace('<link rel="stylesheet" href="./src/ui/style.css" />', () =>
    '<link rel="icon" href="data:image/svg+xml,' + encodeURIComponent(icon) + '"><style>' + css + '</style>')
  .replace('<script type="module" src="./src/main.js"></script>', () =>
    '<script type="module">' + bootstrap + '</script>');
if (!output.includes(bootstrap) || !output.includes(css)) throw new Error('Could not inline the runtime');
const folder = new URL('../_portable/', import.meta.url);
await mkdir(folder, {recursive: true});
await writeFile(new URL('Super-Maudio-World.html', folder), output);
console.log('Built _portable/Super-Maudio-World.html');
