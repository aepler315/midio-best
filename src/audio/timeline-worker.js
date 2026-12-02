import { analyzePreparedAudio } from './AudioAdapter.js';
import { GrooveFingerprint } from '../sim/GrooveFingerprint.js';

self.onmessage = ({ data: { prepared, groove } }) => {
  try {
    const profile = groove ? new GrooveFingerprint(groove) : null;
    const result = analyzePreparedAudio(prepared, profile, (progress) => self.postMessage({ progress }));
    const buffers = result.energyCurves.bands.map((band) => band.buffer);
    self.postMessage({ result }, buffers);
  } catch (error) {
    self.postMessage({ error: String(error?.message || error) });
  }
};

self.postMessage({ ready: true });
