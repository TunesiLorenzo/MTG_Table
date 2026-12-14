/* Run with node --test tests/announcer.test.cjs. The tracker's announcer
   choice and clip joining, on made-up audio: no browser or sound files. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
const joiner = fs.readFileSync(path.join(__dirname, '../js/announcer-join.js'), 'utf8');
const section = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

const RATE = 1000;
/* [[seconds, level], ...] as a decoded clip. */
function clip(parts) {
  const data = Float32Array.from(parts.flatMap(([seconds, level]) =>
    Array.from({ length: Math.round(seconds * RATE) }, (_, i) => (i % 2 ? -level : level))));
  return { sampleRate: RATE, numberOfChannels: 1, length: data.length, duration: data.length / RATE, getChannelData: () => data };
}

function fixture({ recording = '', name = 'Borgo', deck = 'Ur-Dragon' } = {}) {
  const requests = [];
  const sandbox = vm.createContext({
    Blob, requests, broken: false,
    window: {
      URL: { createObjectURL: () => 'blob:joined' },
      OfflineAudioContext: class { decodeAudioData(data, resolve) { resolve(data); } },
      fetch: async (url) => { requests.push(url); return { ok: !sandbox.broken, arrayBuffer: async () => clip([[0.5, 0.5]]) }; },
    },
    announcerSounds: [recording], state: { seats: [{ name, deck }] },
    announcerParts: { names: ['borgo.mp3'], decks: ['UrDragon.mp3'] }, announcerJoinSettings: { gap: 0 },
  });
  vm.runInContext(joiner, sandbox);
  vm.runInContext(section('var CLIP_BLOCK_SECONDS', 'function playEntranceLayer('), sandbox);
  return { sandbox, requests, url: () => vm.runInContext('announcerUrl(0)', sandbox) };
}

test('a recording of the player with the deck is used as it is', () => {
  const { url, requests } = fixture({ recording: 'Borgo_Jace.mp3' });
  assert.equal(url(), 'sound/Announcer/Players/Borgo_Jace.mp3');
  assert.equal(requests.length, 0);
});

test('a borrowed deck gets the name and deck clips joined, once', async () => {
  const { url, requests } = fixture();
  assert.equal(url(), 'sound/Announcer/Players/Names/borgo.mp3');  // Not joined yet: the name alone.
  await flush();
  assert.equal(url(), 'blob:joined');
  assert.deepEqual(requests, ['sound/Announcer/Players/Names/borgo.mp3', 'sound/Announcer/Players/Decks/UrDragon.mp3']);
});

test('a failed join falls back to the name and is tried again', async () => {
  const { sandbox, url } = fixture();
  sandbox.broken = true;
  url();
  await flush();
  sandbox.broken = false;
  assert.equal(url(), 'sound/Announcer/Players/Names/borgo.mp3');
  await flush();
  assert.equal(url(), 'blob:joined');
});

test('missing clips and the silent choice', () => {
  assert.equal(fixture({ deck: 'New brew' }).url(), 'sound/Announcer/Players/Names/borgo.mp3');
  assert.equal(fixture({ deck: '' }).url(), 'sound/Announcer/Players/Names/borgo.mp3');
  assert.equal(fixture({ name: 'Guest' }).url(), '');
  assert.equal(fixture({ recording: 'none' }).url(), '');
});

test('the join skips silence, matches loudness and lets the name ring out', () => {
  const { sandbox } = fixture();
  // Silence, the name, its echo (26 dB down), silence; then a quiet deck clip.
  const name = clip([[0.5, 0], [1, 0.4], [0.5, 0.02], [0.2, 0]]);
  const deck = clip([[0.4, 0], [1, 0.25]]);
  const level = (out, at) => Math.abs(out.channels[0][Math.round(at * RATE)]);
  const joined = sandbox.window.AnnouncerJoin.joinClips(name, deck, 0);
  // 0.03 s of preroll, 1 s of name, then the deck at the name's level.
  assert.ok(Math.abs(level(joined, 0.5) - 0.4) < 0.001);
  assert.ok(Math.abs(level(joined, 1.2) - 0.42) < 0.03);
  assert.ok(Math.abs(joined.channels[0].length / RATE - 2.03) < 0.02);
  // A pause leaves the echo audible between the two.
  const paused = sandbox.window.AnnouncerJoin.joinClips(name, deck, 0.2);
  assert.ok(Math.abs(level(paused, 1.1) - 0.02) < 0.001);
  assert.ok(Math.abs(paused.channels[0].length - joined.channels[0].length - 0.2 * RATE) <= 1);
});

test('a join louder than full scale is turned down, not clipped', () => {
  const { sandbox } = fixture();
  const joined = sandbox.window.AnnouncerJoin.joinClips(clip([[1, 0.9]]), clip([[1, 0.9]]), -0.5);
  const peak = Math.max(...joined.channels[0].map(Math.abs));
  assert.ok(peak <= 0.981 && peak > 0.9);
});

test('the joined recording is a valid 16-bit WAV', async () => {
  const { sandbox } = fixture();
  const blob = sandbox.window.AnnouncerJoin.wavBlob({ sampleRate: RATE, channels: [Float32Array.from([0, 1, -1])] });
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.equal(bytes.toString('latin1', 0, 4) + bytes.toString('latin1', 8, 16), 'RIFFWAVEfmt ');
  assert.equal(bytes.readUInt32LE(24), RATE);
  assert.equal(bytes.length, 44 + 6);
  assert.deepEqual([44, 46, 48].map((at) => bytes.readInt16LE(at)), [0, 32767, -32767]);
});

test('clips are found by player and by deck, whatever the spelling', () => {
  const find = fixture().sandbox.window.AnnouncerJoin.findClip;
  const decks = ['Commodor.mp3', 'MasterOfKeys.mp3', 'NivMizzet.mp3', 'Dina.mp3'];
  assert.equal(find(decks, 'Commodoro'), 'Commodor.mp3');
  assert.equal(find(decks, 'The Master of Keys'), 'MasterOfKeys.mp3');
  assert.equal(find(decks, 'Niv-Mizzet'), 'NivMizzet.mp3');
  assert.equal(find(decks, 'Arcades'), '');
  assert.equal(find(['Danielo.mp3', 'Dave.mp3', 'Ny.mp3'], 'Dani'), 'Danielo.mp3');
  assert.equal(find(['Danielo.mp3', 'Ny.mp3'], 'Nyx'), '');
  assert.equal(find(['Danielo.mp3', 'Daniela.mp3'], 'Dani'), '');
});

test('hard cuts are crossfaded without a dip', () => {
  const { sandbox } = fixture();
  const out = sandbox.window.AnnouncerJoin.joinClips(clip([[1, 0.4]]), clip([[1, 0.4]]), 0).channels[0];
  assert.ok(Math.min(...out.slice(50, 1900).map(Math.abs)) > 0.36);
});
