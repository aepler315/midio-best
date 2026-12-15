import { analyze } from './analyze.js';

self.onmessage = ({ data: { channels, sampleRate } }) => {
  try {
    const descriptor = analyze(channels, sampleRate);
    const buffers = descriptor ? [descriptor.chroma.buffer, descriptor.tone.buffer, descriptor.profile.buffer] : [];
    if (descriptor) for (const cue of Object.values(descriptor.stage)) buffers.push(cue.buffer);
    if (descriptor) for (const cue of Object.values(descriptor.lights)) {
      if (ArrayBuffer.isView(cue)) buffers.push(cue.buffer);
    }
    self.postMessage({ descriptor }, buffers);
  } catch (error) {
    self.postMessage({ error: String(error?.message || error) });
  }
};
