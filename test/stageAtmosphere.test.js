import test from 'node:test';
import assert from 'node:assert/strict';
import { StageAtmosphere } from '../src/render/StageAtmosphere.js';

test('dense kicks leave time for each light accent to fade', () => {
  const atmosphere = new StageAtmosphere(1);
  atmosphere.onKick(1000, 1);
  const firstBank = atmosphere.pulseBank;
  assert.equal(atmosphere.pulseAt(999), 0);
  assert.equal(atmosphere.pulseAt(1032), 1);

  atmosphere.onKick(1125, 1);
  atmosphere.onKick(1250, 1);
  assert.equal(atmosphere.pulseBank, firstBank);
  assert.equal(atmosphere.pulseAt(1300), 0);

  atmosphere.onKick(1500, 0.8);
  assert.notEqual(atmosphere.pulseBank, firstBank);
  assert.equal(atmosphere.pulseAt(1532), 0.8);
});

test('reduced-flash mode and seeking suppress an in-flight accent', () => {
  const atmosphere = new StageAtmosphere(1);
  atmosphere.onKick(1500, 1);
  assert.equal(atmosphere.pulseAt(1532, true), 0);
  atmosphere.reset();
  assert.equal(atmosphere.pulseAt(1532), 0);
  atmosphere.onKick(250, 0.5);
  assert.equal(atmosphere.pulseAt(282), 0.5);
});
