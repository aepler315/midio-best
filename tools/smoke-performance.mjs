/** Browser acceptance check. Pass local recordings only. Captures never contain audio.
 * node tools/smoke-performance.mjs <url> <folder> <recording> <seconds,...> [stage]
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url, folder, file, times = '5,18,36', stage = '720'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  await mkdir(folder, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', err => { errors.push(err.message); console.error(err); });
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().includes('favicon')) {
      errors.push(msg.text()); console.error(msg.text().slice(0, 250));
    }
  });
  if (process.env.OFFLINE) await page.context().setOffline(true);
  await page.goto(url);
  if (await page.locator('#lyricGroundingBtn').getAttribute('aria-pressed') === 'true') {
    await page.click('#lyricGroundingBtn');
  }
  await page.selectOption('#stageRes', stage);
  await page.screenshot({path: join(folder, 'title.png')});
  await page.locator('#fileInput').setInputFiles(file);
  await page.waitForFunction(() => window.__SMW?.sim?.timeMs > 250, null, {timeout: 180000});
  const details = await page.evaluate(() => {
    const {sim, conductor, songSeed, audioEngine} = window.__SMW;
    return { songSeed, duration: conductor.durationMs, bpm: sim.jump.bpm,
      events: conductor.timeline.length, sampleRate: audioEngine.ctx.sampleRate };
  });
  console.log('Ready', details);
  const frames = [];
  if (process.env.REDUCED) await page.keyboard.press('r');
  if (process.env.CONTINUOUS) {
    await page.evaluate(() => {
      const { sim, renderer } = window.__SMW;
      window.samples = [];
      const draw = renderer.draw.bind(renderer);
      renderer.draw = (s, alpha) => {
        draw(s, alpha);
        const mid = s.lerpState(alpha);
        const b = s.broshi;
        const m = s.midasus.p;
        const light = s.biomes.celestialAnchor;
        const limb = light && light.alpha > 0.2 ? Math.hypot(m.x - light.x, m.y - light.y) - light.radius : 999;
        const separation = Math.min(Math.hypot(m.x - mid.midioDrawX, m.y - mid.midioY + 55),
          Math.hypot(m.x - b.renderX, m.y - b.groundY + b.hopY + 30),
          Math.hypot(b.renderX - mid.midioDrawX, b.groundY - b.hopY - 30 - mid.midioY + 55));
        window.samples.push([s.timeMs, performance.now(), window.__SMW.perfLevel, mid.midioDrawX,
          mid.midioY, b.renderX, b.groundY - b.hopY, m.x, m.y, limb, separation,
          window.__SMW.audioEngine.nowMs - s.timeMs, s.gesture.exchange, s.gesture.climax]);
      };
    });
  }
  const targets = times.split(',').map(Number);
  assert.ok(targets.every(t => t >= 0 && t * 1000 < details.duration),
    'All capture times must be within the recording (' + details.duration / 1000 + ' s).');
  for (const t of targets) {
    if (!process.env.CONTINUOUS) await page.evaluate(t => window.__SMW.seek(Math.max(0, t * 1000 - 1500)), t);
    await page.waitForFunction(t => window.__SMW.sim.timeMs >= t * 1000, t, { timeout: (t + 30) * 1000 });
    const shot = await page.evaluate(() => {
      const { sim, perfLevel, audioEngine } = window.__SMW;
      const canvas = document.querySelector('#stage');
      return { target: sim.timeMs, audio: audioEngine.nowMs, perfLevel, img: canvas.toDataURL(),
        size: [canvas.width,canvas.height], midio: [sim.midio.screenX, sim.midio.renderY], broshi: [sim.broshi.renderX, sim.broshi.groundY - sim.broshi.hopY],
        midasus: [sim.midasus.p.x,sim.midasus.p.y], zoom: sim.camera.zoom };
    });
    const { img, ...stats } = shot;
    await writeFile(join(folder, t+'.png'), Buffer.from(img.split(',')[1], 'base64'));
    frames.push(stats);
    console.log(JSON.stringify(stats));
  }
  if (process.env.CONTINUOUS) {
    const samples = await page.evaluate(() => window.samples);
    await writeFile(join(folder, 'samples.json'), JSON.stringify(samples));
    const duration = samples.at(-1)[1] - samples[0][1];
    const fps = (samples.length - 1) * 1000 / duration;
    const minDistance = col => samples.reduce((min, row) => Math.min(min, row[col]), Infinity);
    const frameTimes = samples.slice(1).map((row, i) => row[1] - samples[i][1]).sort((a, b) => a - b);
    const metrics = { fps, frames: samples.length, duration, minLimbDistance: minDistance(9),
      minCastDistance: minDistance(10), medianMs: frameTimes[Math.floor(frameTimes.length / 2)],
      p95Ms: frameTimes[Math.floor(frameTimes.length * 0.95)] };
    console.log('Measured playback', metrics);
    await writeFile(join(folder, 'metrics.json'), JSON.stringify(metrics, null, 2));
    // Logical-stage guards catch a lost performer or a fully occulted star.
    // Inspect the captures as well, since pose extents vary through a turn.
    assert.ok(metrics.minCastDistance >= 90 && metrics.minLimbDistance >= 30);
    assert.ok(samples.every(row => row.slice(3, 9).every((v, i) =>
      Number.isFinite(v) && v >= 0 && v <= (i % 2 ? 720 : 1280))));
  }
  // The control strip auto-hides during playback.
  await page.keyboard.press('p');
  await page.click('#pauseBtn');
  await page.waitForSelector('#pauseBtn[aria-pressed="true"]');
  const at = await page.evaluate(() => window.__SMW.sim.timeMs);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.__SMW.sim.timeMs), at);
  if (process.env.CONTROLS) {
    await page.click('#fullscreenBtn');
    await page.waitForFunction(() => !!document.fullscreenElement);
    await page.click('#fullscreenBtn');
    await page.waitForFunction(() => !document.fullscreenElement);
    const seekPose = async ms => page.evaluate(ms => {
      window.__SMW.seek(ms);
      const {sim} = window.__SMW;
      return [sim.timeMs,sim.songSeed,sim.midio.screenX,sim.midio.renderY,
        sim.broshi.renderX,sim.broshi.hopY,sim.midasus.p.x,sim.midasus.p.y];
    }, ms);
    const pose = await seekPose(9100);
    await seekPose(1400);
    assert.deepEqual(await seekPose(9100), pose);
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.__SMW.sim.timeMs), 9100);
    await seekPose(at);
    console.log('Fullscreen, paused seeks and repeat poses passed.');
  }
  await page.click('#pauseBtn');
  await page.waitForFunction(t => window.__SMW.sim.timeMs > t + 30, at);
  if (process.env.COMPLETE) {
    await page.waitForSelector('#completePanel:not(.hidden)', {timeout: 30000});
    await page.click('#replaySameSeedBtn');
    await page.waitForFunction(() => window.__SMW.sim.timeMs < 3000);
    assert.equal(await page.evaluate(() => window.__SMW.songSeed), details.songSeed);
  }
  await page.click('#stopBtn');
  await page.waitForSelector('#loader:not(.hidden)');
  if (process.env.RELOAD) {
    async function replaceSong(path) {
      await page.evaluate(() => { window.oldShow = window.__SMW; });
      await page.locator('#fileInput').setInputFiles(path);
      await page.waitForFunction(() =>
        window.__SMW !== window.oldShow && window.__SMW?.sim.timeMs > 300, null, { timeout: 180000 });
      return page.evaluate(() => {
        const { songSeed, sim, conductor } = window.__SMW;
        return { seed: songSeed, scenes: sim.score.scenes, events: conductor.timeline.length };
      });
    }
    const repeat = await replaceSong(file);
    assert.equal(repeat.seed, details.songSeed);
    assert.equal(repeat.events, details.events);
    assert.deepEqual(repeat.scenes, await page.evaluate(() => window.oldShow.sim.score.scenes));
    const next = await replaceSong(process.env.RELOAD);
    assert.notEqual(next.seed, details.songSeed);
    await page.keyboard.press('p');
    await page.click('#stopBtn');
    await page.waitForSelector('#loader:not(.hidden)');
    console.log('Cached analysis reproduced the score. A different recording changed the seed.');
  }
  await writeFile(join(folder, 'measurements.json'), JSON.stringify({details, frames, errors}, null, 2));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
