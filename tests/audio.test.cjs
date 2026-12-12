// 音の合成（仕様 §6）: どの音も模擬の AudioContext で例外なく予約でき、長さが決まっている。時刻の換算
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/audio.js');

function mockCtx() {
  const log = { starts: [], osc: [] };
  const param = () => ({ setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = (x) => Object.assign({ connect(d) { return d; } }, x || {});
  const ctx = {
    sampleRate: 48000, currentTime: 0, destination: node(),
    createGain: () => node({ gain: param() }),
    createOscillator: () => { const o = node({ frequency: { setValueAtTime: (f) => log.osc.push(f) }, start: (t) => log.starts.push(t), stop() {} }); return o; },
    createBiquadFilter: () => node({ frequency: param(), Q: param() }),
    createBuffer: (c, n) => ({ sampleRate: 48000, getChannelData: () => new Float32Array(n) }),
    createBufferSource: () => node({ start: (t) => log.starts.push(t), stop() {} }),
  };
  return { ctx, log };
}

test('音: 仕様 §6 の音がそろい、どれも予約できる', () => {
  for (const k of ['deal', 'toss', 'flip', 'pii', 'tap', 'yaku', 'lottery', 'fanfare', 'stamp']) assert.ok(A.KINDS.includes(k), k);
  for (const k of A.KINDS) {
    const { ctx, log } = mockCtx();
    const d = A.play(ctx, ctx.destination, k, 5);
    assert.ok(d > 0 && d < 3, k + ' の長さ ' + d);
    assert.ok(log.starts.length > 0 && log.starts.every((t) => t >= 5), k + ' は予約した時刻から鳴る');
  }
  assert.throws(() => A.play(mockCtx().ctx, null, 'nope', 0));
});
test('音: 〇（ピー）は 1000Hz・0.5秒', () => {
  const { ctx, log } = mockCtx();
  A.play(ctx, ctx.destination, 'pii', 0);
  assert.deepEqual(log.osc, [1000]);
  assert.ok(Math.abs(A.DUR.pii - 0.52) < 1e-9);
});
test('音: サーバー時刻を AudioContext の時刻に直す', () => {
  assert.equal(A.toCtxTime(2000, 1000, 10, 300), 11); // 1秒後
  assert.equal(A.toCtxTime(1000, 1200, 10, 300), 10); // 0.2秒遅れは今すぐ
  assert.equal(A.toCtxTime(1000, 1500, 10, 300), null); // 0.5秒遅れは鳴らさない
});
