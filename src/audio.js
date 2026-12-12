/* もじもじポーカー: 音の合成（Web Audio。音源ファイルは使わない。仕様 docs/01_spec.md §6）
 * 体内時計王の audio.js（commit 436a2db）を手本にした。play(ctx, dest, kind, when) で予約し、鳴る長さ（秒）を返す。
 * ブラウザでは window.MJA、Node では module.exports。 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const TINY = 0.0001;
  const freq = (m) => 440 * Math.pow(2, (m - 69) / 12);

  function gainNode(ctx, dest, v) { const g = ctx.createGain(); g.gain.setValueAtTime(v == null ? 1 : v, 0); g.connect(dest); return g; }
  function osc(ctx, type, f, dest, t0, t1) { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t0); o.connect(dest); o.start(t0); o.stop(t1); return o; }
  function env(g, t0, a, p, d) { g.gain.setValueAtTime(TINY, t0); g.gain.linearRampToValueAtTime(p, t0 + a); g.gain.exponentialRampToValueAtTime(TINY, t0 + a + d); }
  function filter(ctx, type, f, q, dest) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.setValueAtTime(f, 0); if (q != null) b.Q.setValueAtTime(q, 0); b.connect(dest); return b; }
  let noiseBuf = null;
  function noise(ctx, dest, t0, t1) {
    if (!noiseBuf || noiseBuf.sampleRate !== ctx.sampleRate) {
      const n = Math.floor(ctx.sampleRate * 1);
      noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.connect(dest); s.start(t0); s.stop(t1); return s;
  }
  function tone(ctx, out, type, m, t, d, p) { const g = gainNode(ctx, out, 0); env(g, t, 0.005, p == null ? 1 : p, d); osc(ctx, type, freq(m), g, t, t + d + 0.02); }
  /** こすれる音（カードを配る・捨てる） */
  function swish(ctx, out, t, d, f) { const g = gainNode(ctx, out, 0); env(g, t, 0.01, 1, d); noise(ctx, filter(ctx, 'bandpass', f, 0.9, g), t, t + d + 0.05); }

  const S = {};
  const DUR = {};
  // 配る（シャッ×3）
  S.deal = (ctx, out, t) => { for (let i = 0; i < 3; i++) swish(ctx, out, t + i * 0.12, 0.08, 3500); }; DUR.deal = 0.45;
  // 捨てる（シュッ）
  S.toss = (ctx, out, t) => swish(ctx, out, t, 0.12, 2200); DUR.toss = 0.2;
  // めくる（パタッ）
  S.flip = (ctx, out, t) => { swish(ctx, out, t, 0.04, 1800); tone(ctx, out, 'triangle', 60, t + 0.03, 0.06, 0.5); }; DUR.flip = 0.12;
  // 〇をめくる（ピー：正弦波 1000Hz 0.5秒）
  S.pii = (ctx, out, t) => { const g = gainNode(ctx, out, 0); g.gain.setValueAtTime(TINY, t); g.gain.linearRampToValueAtTime(1, t + 0.01); g.gain.setValueAtTime(1, t + 0.48); g.gain.linearRampToValueAtTime(TINY, t + 0.5); osc(ctx, 'sine', 1000, g, t, t + 0.52); }; DUR.pii = 0.52;
  // 選ぶ（コツ）
  S.tap = (ctx, out, t) => tone(ctx, out, 'sine', 84, t, 0.05, 0.6); DUR.tap = 0.07;
  // 役が出た（キラーン）
  S.yaku = (ctx, out, t) => { [84, 88, 91, 96].forEach((m, i) => tone(ctx, out, 'triangle', m, t + i * 0.06, 0.4, 0.5)); tone(ctx, out, 'sine', 103, t + 0.25, 0.6, 0.3); }; DUR.yaku = 0.9;
  // お題のくじ（ドラムロール1.6秒→ジャン）
  S.lottery = (ctx, out, t) => {
    const g = gainNode(ctx, out, 0);
    g.gain.setValueAtTime(TINY, t); g.gain.linearRampToValueAtTime(0.25, t + 0.15); g.gain.linearRampToValueAtTime(0.7, t + 1.5); g.gain.exponentialRampToValueAtTime(TINY, t + 1.6);
    const trem = ctx.createGain(); trem.gain.setValueAtTime(0.5, t); trem.connect(g);
    const l = ctx.createOscillator(); l.frequency.setValueAtTime(18, t); const lg = ctx.createGain(); lg.gain.setValueAtTime(0.5, t); l.connect(lg); lg.connect(trem.gain); l.start(t); l.stop(t + 1.6);
    noise(ctx, filter(ctx, 'bandpass', 600, 0.8, trem), t, t + 1.6);
    [72, 76, 79].forEach((m) => tone(ctx, out, 'square', m, t + 1.6, 0.5, 0.25));
  }; DUR.lottery = 2.2;
  // 優勝（ファンファーレ）
  S.fanfare = (ctx, out, t) => {
    const notes = [[67, 0, 0.14], [67, 0.15, 0.14], [67, 0.3, 0.14], [72, 0.45, 0.7], [76, 0.45, 0.7], [79, 0.45, 0.7]];
    for (const [m, d, len] of notes) { const g = gainNode(ctx, out, 0); env(g, t + d, 0.02, 0.5, len); osc(ctx, 'sawtooth', freq(m), filter(ctx, 'lowpass', 3000, 0.7, g), t + d, t + d + len + 0.05); }
  }; DUR.fanfare = 1.3;
  // スタンプ（ポン）
  S.stamp = (ctx, out, t) => { tone(ctx, out, 'sine', 79, t, 0.1, 0.7); tone(ctx, out, 'sine', 86, t + 0.06, 0.12, 0.5); }; DUR.stamp = 0.2;

  const VOL = { deal: 0.5, toss: 0.5, flip: 0.6, pii: 0.25, tap: 0.4, yaku: 0.3, lottery: 0.45, fanfare: 0.28, stamp: 0.35 };
  const KINDS = Object.keys(S);

  /** 予約して鳴らす。戻り値: 鳴る長さ（秒） */
  function play(ctx, dest, kind, when) {
    if (!S[kind]) throw new Error('知らない音: ' + kind);
    S[kind](ctx, gainNode(ctx, dest, VOL[kind]), when);
    return DUR[kind];
  }
  /** サーバー時刻 serverT を AudioContext の時刻に直す。過ぎていれば lateOk（ms）以内なら今すぐ、それより遅れたら null */
  function toCtxTime(serverT, serverNow, ctxNow, lateOk) {
    const d = (serverT - serverNow) / 1000;
    if (d >= 0) return ctxNow + d;
    return -d * 1000 <= (lateOk == null ? 300 : lateOk) ? ctxNow : null;
  }
  const api = { freq, KINDS, DUR, VOL, play, toCtxTime };
  if (isNode) module.exports = api;
  else root.MJA = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
