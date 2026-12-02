import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
try {
  const page = await browser.newPage();
  const origin = 'http://localhost';
  await page.route(`${origin}/`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  for (const name of ['StemSeparator.js', 'bands.js']) {
    const path = fileURLToPath(new URL(`../src/audio/${name}`, import.meta.url));
    await page.route(`${origin}/${name}`, (route) => route.fulfill({ path, contentType: 'text/javascript' }));
  }
  await page.goto(origin);

  const result = await page.evaluate(async () => {
    const { separateStems, separateStemsSequential } = await import('/StemSeparator.js');

    function makeMix(sampleRate, tonesByChannel) {
      const buffer = new AudioBuffer({ length: sampleRate, sampleRate, numberOfChannels: tonesByChannel.length });
      for (const [channel, tones] of tonesByChannel.entries()) {
        const data = buffer.getChannelData(channel);
        for (let i = 0; i < data.length; i++) {
          for (const hz of tones) data[i] += 0.05 * Math.sin(2 * Math.PI * hz * i / sampleRate);
        }
      }
      return buffer;
    }

    // Project onto both phases so a crossover's delay does not affect its measured gain.
    function gain(buffer, channel, hz) {
      const data = buffer.getChannelData(channel);
      let inPhase = 0;
      let quadrature = 0;
      for (let i = data.length / 2; i < data.length; i++) {
        const angle = 2 * Math.PI * hz * i / buffer.sampleRate;
        inPhase += data[i] * Math.sin(angle);
        quadrature += data[i] * Math.cos(angle);
      }
      return [inPhase, quadrature].map((v) => v * 4 / (data.length * 0.05));
    }

    function summedGain(stems, channel, hz) {
      let x = 0;
      let y = 0;
      for (const stem of stems) {
        const [a, b] = gain(stem, channel, hz);
        x += a;
        y += b;
      }
      return Math.hypot(x, y);
    }

    const crossovers = [60, 250, 500, 2000, 4000, 8000];
    const bandTones = [30, 120, 350, 1000, 2800, 5600, 12000];
    const source = makeMix(48000, [crossovers, bandTones]);
    const parallelProgress = [];
    const stems = await separateStems(source, (value) => parallelProgress.push(value));
    const analysisStems = [];
    await separateStemsSequential(source, (index, stem) => { analysisStems[index] = stem; }, null,
      { phaseCoherent: false });

    const lowRate = makeMix(12000, [[5000]]);
    const ordered = [];
    const lowRateStems = [];
    await separateStemsSequential(lowRate, async (index, stem) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      lowRateStems.push(stem);
      ordered.push(index);
    }, (progress) => ordered.push(progress));

    async function abortAt(phase) {
      const controller = new AbortController();
      const bands = [];
      const progress = [];
      if (phase === 'before render') controller.abort();
      const pending = separateStemsSequential(lowRate, async (index) => {
        bands.push(index);
        if (phase === 'during callback') controller.abort();
      }, (value) => progress.push(value), { signal: controller.signal });
      if (phase === 'during render') controller.abort();
      const error = await pending.then(() => 'resolved', (reason) => reason.name);
      return { error, bands, progress };
    }

    return {
      shapes: stems.map((stem) => [stem.numberOfChannels, stem.length, stem.sampleRate]),
      parallelProgress,
      crossoverGains: crossovers.map((hz) => [hz, summedGain(stems, 0, hz)]),
      toneGains: bandTones.map((hz) => stems.map((stem) => Math.hypot(...gain(stem, 1, hz)))),
      analysisSubAtCrossover: gain(analysisStems[0], 0, 60),
      analysisBassAtCrossover: Math.hypot(...gain(analysisStems[1], 0, 60)),
      analysisSubAt120Hz: Math.hypot(...gain(analysisStems[0], 1, 120)),
      analysisBassAt30Hz: Math.hypot(...gain(analysisStems[1], 1, 30)),
      ordered,
      lowRateGain: summedGain(lowRateStems, 0, 5000),
      lowRateAirIsSilent: lowRateStems[6].getChannelData(0).every((sample) => sample === 0),
      beforeRender: await abortAt('before render'),
      duringRender: await abortAt('during render'),
      duringCallback: await abortAt('during callback'),
    };
  });

  const indices = Array.from({ length: 7 }, (_, i) => i);
  assert.deepEqual(result.shapes, indices.map(() => [2, 48000, 48000]));
  assert.deepEqual(result.parallelProgress, indices.map((i) => (i + 1) / 7));
  for (const [hz, gain] of result.crossoverGains) {
    assert.ok(Math.abs(gain - 1) < 0.01, `${hz} Hz crossover summed to ${gain.toFixed(3)} gain`);
  }
  for (const [band, gains] of result.toneGains.entries()) {
    assert.ok(gains[band] > 0.60, `Band ${band} attenuated its center tone to ${gains[band].toFixed(3)}`);
    assert.ok(gains.every((gain, i) => i === band || gain < 0.25), `Band ${band} leaked: ${gains}`);
  }
  const [inPhase, quadrature] = result.analysisSubAtCrossover;
  assert.ok(Math.abs(inPhase + 0.5) < 0.01 && Math.abs(quadrature) < 0.01,
    `Analysis crossover added phase compensation or changed gain: ${result.analysisSubAtCrossover}`);
  assert.ok(Math.abs(result.analysisBassAtCrossover - 0.5) < 0.01);
  assert.ok(result.analysisSubAt120Hz < 0.06, `Sub leaked at 120 Hz: ${result.analysisSubAt120Hz}`);
  assert.ok(result.analysisBassAt30Hz < 0.06, `Bass leaked at 30 Hz: ${result.analysisBassAt30Hz}`);
  assert.deepEqual(result.ordered, indices.flatMap((i) => [i, (i + 1) / 7]));
  assert.ok(Math.abs(result.lowRateGain - 1) < 0.01, `12 kHz input summed to ${result.lowRateGain.toFixed(3)} gain`);
  assert.ok(result.lowRateAirIsSilent);
  assert.deepEqual(result.beforeRender, { error: 'AbortError', bands: [], progress: [] });
  assert.deepEqual(result.duringRender, { error: 'AbortError', bands: [], progress: [] });
  assert.deepEqual(result.duringCallback, { error: 'AbortError', bands: [0], progress: [] });
  console.log('Stem separation verified in Chromium.');
} finally {
  await browser.close();
}
