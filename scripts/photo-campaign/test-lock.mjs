import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir, hostname } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { acquireLock } from './lock.mjs';

function fixture(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'resumora-lock-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'nested', '.lock');
}
const owner = (pid = 2147483647, token = 'dead-owner') => ({
  pid, token, hostname: hostname(), createdAt: '2000-01-01T00:00:00.000Z',
});

test('creates the parent directory and acquires exclusively', (t) => {
  const file = fixture(t);
  const first = acquireLock(file);
  assert.equal(first.acquired, true);
  assert.equal(acquireLock(file).acquired, false);
  assert.equal(first.release(), true);
  assert.equal(first.release(), false);
});

test('old timestamps do not permit stealing a live owner lock', (t) => {
  const file = fixture(t), first = acquireLock(file);
  utimesSync(file, new Date(0), new Date(0));
  assert.equal(acquireLock(file).acquired, false);
  assert.equal(first.release(), true);
});

test('recovers a proven-dead same-host owner', (t) => {
  const file = fixture(t), initial = acquireLock(file);
  initial.release();
  writeFileSync(file, JSON.stringify(owner()));
  const recovered = acquireLock(file, { isAlive: () => false });
  assert.equal(recovered.acquired, true);
  assert.notEqual(JSON.parse(readFileSync(file)).token, 'dead-owner');
  assert.equal(recovered.release(), true);
});

test('foreign owner, malformed metadata and unknown liveness fail closed', (t) => {
  const file = fixture(t), initial = acquireLock(file);
  initial.release();
  for (const content of ['', '1234', '{}', JSON.stringify({ ...owner(), hostname: 'other-host' })]) {
    writeFileSync(file, content);
    assert.equal(acquireLock(file, { isAlive: () => false }).acquired, false);
    assert.equal(readFileSync(file, 'utf8'), content);
  }
  writeFileSync(file, JSON.stringify(owner()));
  assert.equal(acquireLock(file, { isAlive: () => null }).acquired, false);
  assert.equal(acquireLock(file, { isAlive: () => { throw new Error('unknown'); } }).acquired, false);
});

test('release cannot remove a successor owner token', (t) => {
  const file = fixture(t), first = acquireLock(file);
  const replacement = { ...first.owner, token: 'successor' };
  writeFileSync(file, JSON.stringify(replacement));
  assert.equal(first.release(), false);
  assert.equal(JSON.parse(readFileSync(file)).token, 'successor');
});

test('an abandoned recovery guard requires review rather than unsafe reaping', (t) => {
  const file = fixture(t), initial = acquireLock(file);
  initial.release();
  writeFileSync(file, JSON.stringify(owner()));
  writeFileSync(`${file}.recovery`, JSON.stringify(owner(2147483647, 'guard')));
  const result = acquireLock(file, { isAlive: () => false });
  assert.equal(result.acquired, false);
  assert.match(result.reason, /guard requires review/);
  assert.equal(JSON.parse(readFileSync(file)).token, 'dead-owner');
});

function message(child, wanted) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('Child lock test timed out')), 8000);
    const onMessage = (value) => { if (wanted(value)) finish(null, value); };
    const onError = (error) => finish(error);
    const finish = (error, value) => {
      clearTimeout(timer); child.off('message', onMessage); child.off('error', onError);
      error ? reject(error) : resolve(value);
    };
    child.on('message', onMessage); child.on('error', onError);
  });
}

for (const stale of [false, true]) {
  test(`two real child processes have one winner${stale ? ' during dead-owner recovery' : ''}`, async (t) => {
    const file = fixture(t);
    if (stale) {
      const initial = acquireLock(file); initial.release();
      writeFileSync(file, JSON.stringify(owner()));
    }
    const script = `
      import { acquireLock } from ${JSON.stringify(new URL('./lock.mjs', import.meta.url).href)};
      let lock;
      process.on('message', msg => {
        if (msg === 'go') {
          lock = acquireLock(${JSON.stringify(file)});
          process.send({ result: true, acquired: lock.acquired });
        } else if (msg === 'stop') {
          lock?.release();
          process.send({ stopped: true }, () => process.exit(0));
        }
      });
      process.send({ ready: true });
    `;
    const children = [0, 1].map(() => spawn(process.execPath, ['--input-type=module', '-e', script], {
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    }));
    t.after(() => { for (const child of children) child.kill(); });
    await Promise.all(children.map(child => message(child, value => value.ready)));
    const results = children.map(child => message(child, value => value.result));
    for (const child of children) child.send('go');
    assert.equal((await Promise.all(results)).filter(value => value.acquired).length, 1);
    const stopped = children.map(child => message(child, value => value.stopped));
    for (const child of children) child.send('stop');
    await Promise.all(stopped);
    const next = acquireLock(file);
    assert.equal(next.acquired, true); next.release();
  });
}
