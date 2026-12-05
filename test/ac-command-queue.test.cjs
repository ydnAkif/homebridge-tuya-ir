const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ACCommandQueue } = require('../dist/lib/accessories/ACCommandQueue');

test('scene writes are serialized in power, mode, temperature order', async () => {
  const q = new ACCommandQueue(10, 15);
  const calls = [];
  let active = 0;
  let lastEnd = 0;
  const add = (code, value) => q.enqueue(code, value, async () => {
    assert.equal(active++, 0);
    if (lastEnd) assert.ok(Date.now() - lastEnd >= 14);
    calls.push(code);
    await new Promise(resolve => setTimeout(resolve, 5));
    lastEnd = Date.now();
    active--;
  });
  await Promise.all([add('temp', 30), add('power', 1), add('mode', 1)]);
  assert.deepEqual(calls, ['power', 'mode', 'temp']);
});

test('a failed command does not block subsequent commands', async () => {
  const q = new ACCommandQueue(0, 0);
  const calls = [];
  const first = q.enqueue('mode', 1, async () => { throw new Error('API failed'); });
  const second = q.enqueue('temp', 30, async () => { calls.push('temp'); });
  const results = await Promise.allSettled([first, second]);
  assert.equal(results[0].status, 'rejected');
  assert.equal(results[1].status, 'fulfilled');
  assert.deepEqual(calls, ['temp']);
});

test('repeated power changes preserve arrival order', async () => {
  const q = new ACCommandQueue(10, 0);
  const calls = [];
  await Promise.all([1, 0, 1].map(value => q.enqueue('power', value, async () => { calls.push(value); })));
  assert.deepEqual(calls, [1, 0, 1]);
});

test('writes arriving during an active request never overlap it', async () => {
  const q = new ACCommandQueue(0, 0);
  let release;
  let started;
  const gate = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { started = resolve; });
  const calls = [];
  const a = q.enqueue('power', 1, async () => { calls.push('start'); started(); await gate; calls.push('end'); });
  await ready;
  const b = q.enqueue('temp', 30, async () => { calls.push('temp'); });
  release();
  await Promise.all([a, b]);
  assert.deepEqual(calls, ['start', 'end', 'temp']);
});
