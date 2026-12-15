import { mixToMono } from './AudioAdapter.js';

/**
 * Analyze decoded audio in a worker. Preserve stereo for Songprint's stereo
 * analysis and fold surround channels into a single PCM stream.
 */
export async function analyzeSongprint(audioBuffer, { signal } = {}) {
  signal?.throwIfAborted();
  // Chromium blocks module workers from opaque file:// origins. The
  // portable build already bundles every import into a standalone blob.
  const worker = typeof __SONGPRINT_WORKER__ !== 'undefined'
    ? new Worker(__SONGPRINT_WORKER__)
    : new Worker(new URL('./songprint/worker.js', import.meta.url), { type: 'module' });

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      signal?.removeEventListener('abort', abort);
      worker.terminate();
    };
    const fail = error => {
      cleanup();
      reject(error);
    };
    const abort = () => fail(signal.reason);

    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data: { descriptor, error } }) => {
      if (error) {
        fail(new Error(error));
        return;
      }
      cleanup();
      resolve(descriptor);
    };
    worker.onerror = event => fail(new Error(event.message || 'Songprint analysis worker failed'));
    worker.onmessageerror = () => fail(new Error('Could not read the Songprint descriptor'));

    try {
      // Transfer owned buffers so the playback AudioBuffer stays intact.
      const channels = audioBuffer.numberOfChannels > 2
        ? [mixToMono(audioBuffer)]
        : Array.from({ length: audioBuffer.numberOfChannels }, (_, i) => audioBuffer.getChannelData(i).slice());
      worker.postMessage({ channels, sampleRate: audioBuffer.sampleRate }, channels.map(channel => channel.buffer));
    } catch (error) {
      fail(error);
    }
  });
}
