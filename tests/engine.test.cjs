// カード・役の判定・進行の再生（仕様 §2〜§5、受け入れ基準 3・4）
// 実行: node --test tests/engine.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/engine.js');

const ch = (s) => Array.from(s);
const T0 = 1_000_000;
const meta = (n, extra) => Object.assign({ players: Array.from({ length: n }, (_, i) => 'p' + i), names: {}, host: 'p0', seed: 12345, odai: [3, 0, 29], ver: 1, createdAt: T0 }, extra || {});

// ---- カード ----
test('142枚の内訳（原本 §2）', () => {
  assert.equal(E.CARDS.length, 142);
  const cnt = (c) => E.CARDS.filter((x) => x === c).length;
  assert.deepEqual([cnt('い'), cnt('あ'), cnt('そ'), cnt('が'), cnt('ぱ'), cnt('ー'), cnt('〇'), cnt('金')], [3, 2, 1, 1, 1, 4, 3, 1]);
  assert.equal(new Set(E.CARDS).size, 15 + 26 + 5 + 20 + 5 + 1 + 1 + 8);
});
test('切り順は seed とラウンドで決まる（全端末で同じ）', () => {
  const a = E.deckOf(7, 0), b = E.deckOf(7, 0), c = E.deckOf(7, 1), d = E.deckOf(8, 0);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c); assert.notDeepEqual(a, d);
  assert.deepEqual(a.slice().sort((x, y) => x - y), E.CARDS.map((_, i) => i));
});
test('配る・引く位置（D2）: 8人×15枚が重ならない', () => {
  const deck = E.deckOf(1, 0), used = new Set();
  for (let j = 0; j < 8; j++) {
    for (const c of E.dealOf(deck, j)) used.add(c);
    for (let m = 0; m < 10; m++) used.add(E.drawOf(deck, j, m));
  }
  assert.equal(used.size, 120);
});
test('はじめるときのくじ: お題は重ならない3つ、seed は整数', () => {
  for (let s = 1; s < 50; s++) {
    const x = E.drawStart(E.rng(s));
    assert.equal(new Set(x.odai).size, 3);
    assert.ok(x.odai.every((i) => i >= 0 && i < 30));
    assert.ok(Number.isInteger(x.seed) && x.seed >= 0);
  }
});

// ---- 変換・小さい字・カタカナ ----
test('゛゜の変換: は→ば→ぱ→は、か↔が、対象外は null', () => {
  assert.deepEqual(['は', 'ば', 'ぱ', 'か', 'が', 'つ', 'づ'].map(E.nextConv), ['ば', 'ぱ', 'は', 'が', 'か', 'づ', 'つ']);
  assert.equal(E.nextConv('ん'), null); assert.equal(E.nextConv('あ'), null); assert.equal(E.nextConv('金'), null); assert.equal(E.nextConv('う'), null);
  assert.ok(E.convOk('は', 'ぱ')); assert.ok(!E.convOk('は', 'は')); assert.ok(!E.convOk('か', 'ぱ'));
});
test('言葉の組み立て: 並べ替え・変換・小さい字（変換の後に小さい字）・不正な項目は戻す', () => {
  const hand = ch('つはやきん');
  const w = E.cleanWord(hand, { o: '43210', sm: '10100', di: 1, dc: 'ぱ', ka: true });
  assert.deepEqual(E.wordChars(hand, w), ch('んきゃぱっ'));
  assert.equal(w.ka, true);
  // 並びが重複 → 01234、変換先が違う組 → 使っていない、変換で濁った字は小さくならない
  const w2 = E.cleanWord(hand, { o: '00123', sm: '10000', di: 0, dc: 'づ', ka: 'yes' });
  assert.deepEqual(E.wordChars(hand, w2), ch('づはやきん'));
  assert.equal(w2.ka, false);
  const w3 = E.cleanWord(hand, { o: '01234', sm: '00000', di: 4, dc: 'が' });
  assert.equal(w3.di, -1);
  assert.deepEqual(E.wordChars(hand, E.cleanWord(hand, null)), hand);
});
test('カタカナ表示: 漢字と〇はそのまま、小さい字も、ーもそのまま', () => {
  assert.deepEqual(E.showChars(ch('ぱっ金〇ー'), true), ch('パッ金〇ー'));
  assert.deepEqual(E.showChars(ch('ぱっ金〇ー'), false), ch('ぱっ金〇ー'));
});

// ---- 辞書 ----
test('辞書: 4文字・5文字があり、作れない字は入らない', () => {
  const D = E.dict();
  assert.ok(D.w4.size > 3000 && D.w5.size > 2000);
  assert.ok(D.w5.has('あかちゃん'));
  assert.deepEqual([D.w4.size, D.w5.size], [5768, 2940], '件数（仕様 D16）');
  for (const w of [...D.w4, ...D.w5]) assert.ok(ch(w).every(E.isMakeable), w);
  assert.ok(![...D.w5].some((w) => /[ぁぃぅぇぉゎゐゑゔァ-ヶ]/.test(w)));
});

// ---- 役（仕様 §4） ----
const Y = (s) => E.yakuOf(ch(s)).sort();
test('役: ファイブカード・ことば入り（左寄せ・右寄せ・重ならない）', () => {
  assert.ok(Y('あかちゃん').includes('five'));
  assert.ok(!Y('あかちゃん').includes('kotoba'));
  assert.deepEqual(Y('〇あいさつ'), ['kotoba']);
  assert.ok(Y('あいさつ金').includes('kotoba'));
  assert.ok(!Y('あい〇さつ').includes('kotoba'));
  assert.ok(!Y('大豚〇まん').includes('five'));
});
test('役: 回文（〇〇・ーー可、つ≠っ、は≠ば）', () => {
  assert.ok(Y('しんぶんし').includes('kaibun'));
  assert.ok(Y('〇ーあー〇').includes('kaibun'));
  assert.ok(!Y('つあいあっ').includes('kaibun'));
  assert.ok(!Y('はあいあば').includes('kaibun'));
});
test('役: 濁点フラッシュ・行ストレート・母音統一（ん・ー・〇・漢字は不成立、小さい字・を・濁音の行）', () => {
  assert.deepEqual(Y('がぎぐげご'), ['daku', 'gyo']);
  assert.ok(Y('ぱばびぶぽ').includes('daku'));
  assert.ok(!Y('がぎぐげこ').includes('daku'));
  assert.ok(Y('たちっでと').includes('gyo'), '小さい字・濁音はもとの行');
  assert.ok(Y('わをわをわ').includes('gyo'));
  assert.ok(!Y('かきくけん').includes('gyo'));
  assert.ok(Y('あかさたな').includes('boin'));
  assert.ok(Y('おをこそと').includes('boin'), 'を は お');
  assert.ok(Y('やゃかさた').includes('boin'), '小さい字はもとの字');
  assert.ok(!Y('あかさたー').includes('boin'));
  assert.ok(!Y('あかさた金').includes('boin'));
  assert.ok(!Y('あかさた〇').includes('daku'));
});
test('役ボーナスの上限 ＋5', () => {
  assert.equal(E.bonusOf(['daku', 'gyo']), 5);
  assert.equal(E.bonusOf(['kotoba', 'boin']), 3);
  assert.equal(E.bonusOf([]), 0);
});

// ---- 再生 ----
/** 記録を積む小道具 */
function Rec() {
  const rec = { log: [], ex: {}, word: {}, votes: {}, join: {} };
  const put = (o, keys, v) => { let n = o; for (const k of keys.slice(0, -1)) n = n[k] = n[k] || {}; n[keys[keys.length - 1]] = v; };
  return {
    rec,
    ex: (r, k, p, d, t) => put(rec.ex, [r, k, p], { d, t }),
    word: (r, p, w, t) => put(rec.word, [r, p], Object.assign({ o: '01234', sm: '00000', di: -1, dc: '', ka: false, t }, w)),
    vote: (r, p, a, b, t) => put(rec.votes, [r, p], Object.assign({ a, t }, b ? { b } : {})),
    to: (st, t) => rec.log.push({ p: 'x', k: 'to', f: st.mark, t: t == null ? st.deadline : t }),
    next: (st, p, t) => rec.log.push({ p, k: 'next', f: st.mark, t }),
    join: (p, t) => { rec.join[p] = { name: 'あと' + p, t }; },
  };
}
const go = (m, R) => E.replay(m, R.rec);

test('3人で3ラウンド通し: 早締め・発表の順と親・投票・点・順位', () => {
  const m = meta(3, { host: 'p1', players: ['p1', 'p0', 'p2'] }), R = Rec();
  let st = go(m, R);
  assert.equal(st.phase, 'deal'); assert.deepEqual(st.RP[0], ['p1', 'p0', 'p2']); assert.equal(st.parent[0], 'p1');
  assert.deepEqual(st.order[0], ['p0', 'p2', 'p1'], '親の次の人から、親が最後');
  for (let r = 0; r < 3; r++) {
    st = go(m, R); assert.equal(st.phase, 'deal'); assert.equal(st.r, r);
    R.to(st); st = go(m, R); assert.equal(st.mark, 'ex:' + r + ':0');
    const s0 = st.start;
    for (const p of st.RP[r]) R.ex(r, 0, p, p === 'p0' ? '11000' : '00000', s0 + 100);
    st = go(m, R); assert.equal(st.mark, 'ex:' + r + ':1', '全員そろえば早締め'); assert.equal(st.start, s0 + 100);
    for (const p of st.RP[r]) R.ex(r, 1, p, '00000', st.start + 50);
    st = go(m, R); assert.equal(st.phase, 'build');
    for (const p of st.RP[r]) R.word(r, p, {}, st.start + 10);
    st = go(m, R); assert.equal(st.phase, 'rev'); assert.equal(st.i, 0);
    for (let i = 0; i < 3; i++) {
      const par = st.parent[r];
      R.next(st, 'p9', st.start + E.T.FLIP + 1); // 親以外は無視
      R.next(st, par, st.start + E.T.FLIP - 1); // FLIP 前は無視
      st = go(m, R); assert.equal(st.i, i);
      R.next(st, par, st.start + E.T.FLIP);
      st = go(m, R);
    }
    assert.equal(st.phase, 'vote');
    const [a, b, c] = st.RP[r];
    R.vote(r, a, b, c, st.start + 5); R.vote(r, b, a, null, st.start + 6); R.vote(r, c, c, null, st.start + 7); // c の自分への票は無効
    st = go(m, R); assert.equal(st.phase, 'vote', '無効な票の人がいるので早締めしない');
    R.to(st); st = go(m, R); assert.equal(st.phase, 'res');
    const res = st.results[r];
    assert.equal(res[b].vote, 2, '3人のときは2番を無視'); assert.equal(res[a].vote, 2); assert.equal(res[c].vote, 0);
    assert.ok(!res[c].yaku.includes('nochange'), '票0ならノーチェンジなし');
    if (b !== 'p0') assert.ok(res[b].yaku.includes('nochange'), '交換なし＋票あり');
    R.to(st); st = go(m, R);
  }
  assert.equal(st.phase, 'final');
  assert.equal(st.standings.length, 3);
  const sums = st.standings.map((x) => x.sum);
  assert.deepEqual(sums, sums.slice().sort((x, y) => y - x));
  assert.deepEqual(go(m, R), st, '同じ記録なら同じ状態');
});

test('交換: 捨てた位置に自分の決まった位置の札が入る・山札の残り', () => {
  const m = meta(4), R = Rec();
  let st = go(m, R); R.to(st); st = go(m, R);
  const before = st.hand.p2.slice(), j = st.RP[0].indexOf('p2');
  R.ex(0, 0, 'p2', '10100', st.start + 1);
  assert.deepEqual(E.handAfter(st, 'p2', '10100'), [E.drawOf(st.decks[0], j, 0), before[1], E.drawOf(st.decks[0], j, 1), before[3], before[4]]);
  R.to(st); st = go(m, R);
  assert.deepEqual(st.hand.p2, [E.drawOf(st.decks[0], j, 0), before[1], E.drawOf(st.decks[0], j, 1), before[3], before[4]]);
  assert.equal(E.deckLeft(st), 142 - 20 - 2);
  assert.ok(st.changed.p2); assert.ok(!st.changed.p0);
});

test('時間切れ: 交換なし・言葉は手札の並び・投票なし。印違い・締め切り前の to は無視', () => {
  const m = meta(3), R = Rec();
  let st = go(m, R);
  R.rec.log.push({ p: 'x', k: 'to', f: 'ex:0:0', t: st.deadline + 5 });
  st = go(m, R); assert.equal(st.phase, 'deal');
  R.to(st); st = go(m, R); assert.equal(st.mark, 'ex:0:0');
  R.to(st); st = go(m, R); assert.equal(st.mark, 'ex:0:1');
  R.to(st); st = go(m, R); assert.equal(st.phase, 'build');
  const hand = st.hand.p0.slice();
  R.word(0, 'p0', { o: '43210' }, st.deadline); // 締め切りちょうど → 無効
  R.to(st); st = go(m, R); assert.equal(st.phase, 'rev');
  assert.deepEqual(st.words[0].p0.cards, hand);
  assert.deepEqual(st.words[0].p0.w.o, [0, 1, 2, 3, 4]);
  for (let i = 0; i < 3; i++) { R.to(st); st = go(m, R); }
  assert.equal(st.phase, 'vote');
  R.to(st); st = go(m, R);
  assert.equal(st.phase, 'res');
  for (const p of st.RP[0]) assert.equal(st.results[0][p].vote, 0);
});

test('途中参加（D3）: 始まりの1秒より前の join だけ次のラウンドから（3人の卓で境目を確かめる）', () => {
  const m = meta(3), R = Rec();
  let st = go(m, R);
  const toRes = () => { for (let g = 0; g < 30 && !(st.phase === 'res'); g++) { R.to(st); st = go(m, R); } };
  toRes();
  const tNext = st.deadline; // res の to をこの時刻に書く → 次のラウンドの始まり
  R.join('j1', tNext - 1001); R.join('j2', tNext - 1000); R.join('j3', tNext - 2000);
  R.to(st, tNext); st = go(m, R);
  assert.equal(st.r, 1);
  assert.deepEqual(st.RP[1].slice(3), ['j3', 'j1'], '1秒より前の人だけ、早い順');
  assert.ok(!st.RP[1].includes('j2'), 'ちょうど1秒前は次の次から');
  assert.ok(st.P.includes('j3')); assert.equal(st.sum.j3, 0);
  assert.equal(st.names.j3, 'あとj3');
  toRes(); R.to(st); st = go(m, R);
  assert.equal(st.r, 2); assert.deepEqual(st.RP[2].slice(3), ['j3', 'j1', 'j2'], 'j2 はラウンド3から');
});
test('途中参加（D3）: 9人目は入らない', () => {
  const m = meta(7), R = Rec();
  let st = go(m, R);
  for (let g = 0; g < 30 && !(st.phase === 'res'); g++) { R.to(st); st = go(m, R); }
  const tNext = st.deadline;
  R.join('j1', tNext - 3000); R.join('j2', tNext - 2000);
  R.to(st, tNext); st = go(m, R);
  assert.deepEqual(st.RP[1].slice(7), ['j1'], '8人まで');
  assert.ok(!st.P.includes('j2'));
});

test('抜けた人（D4）: 記録が無くても進み、点は残り、発表もされる', () => {
  const m = meta(3), R = Rec();
  let st = go(m, R);
  for (let g = 0; g < 40 && st.phase !== 'final'; g++) {
    if (st.phase === 'vote' && st.r === 0) { R.vote(0, 'p0', 'p1', null, st.start + 1); R.vote(0, 'p2', 'p1', null, st.start + 1); }
    R.to(st); st = go(m, R);
  }
  assert.equal(st.phase, 'final');
  assert.equal(st.sum.p1, 4 + (st.results[0].p1.bonus) + st.results[1].p1.pts + st.results[2].p1.pts);
  assert.ok(st.standings.some((x) => x.pid === 'p1'));
});

test('不正な meta で止まる', () => {
  for (const bad of [meta(2), meta(9), meta(3, { host: 'zz' }), meta(3, { host: 'p1' }), meta(3, { seed: 2147483648 }), meta(3, { odai: [1, 1, 2] }), meta(3, { odai: [1, 2] }), meta(3, { seed: -1 }), meta(3, { seed: 1.5 }), meta(3, { createdAt: null })]) {
    const st = E.replay(bad, {});
    assert.ok(st.stopped, JSON.stringify(bad));
    assert.equal(st.deadline, null);
  }
});

test('同点は同じ順位、殿堂入りの人数（D9）', () => {
  const st = { P: ['a', 'b', 'c', 'd'], sum: { a: 5, b: 9, c: 5, d: 1 } };
  assert.deepEqual(E.standings(st).map((x) => [x.pid, x.place]), [['b', 1], ['a', 2], ['c', 2], ['d', 4]]);
  assert.deepEqual([3, 4, 5, 6, 8].map(E.hallNeed), [1, 2, 2, 3, 4]);
  const s2 = { RP: [['a', 'b', 'c']] };
  assert.equal(E.hallCount(s2, 0, 'a', { a: {}, b: {}, z: {} }), 1, '本人と参加者でない人は数えない');
});

test('ーを含む言葉もファイブカード・ことば入りになる（仕様 §4）', () => {
  const D = E.dict();
  const w5 = [...D.w5].find((w) => w.includes('ー')), w4 = [...D.w4].find((w) => w.includes('ー'));
  assert.ok(E.yakuOf(ch(w5)).includes('five'), w5);
  assert.ok(E.yakuOf(ch(w4 + '〇')).includes('kotoba'), w4);
});
test('word の項目ごとの検査（sm が つやゆよ 以外・dc が組に無い・di が範囲外 → それぞれ戻す）', () => {
  const hand = ch('かつはあん');
  const w = E.cleanWord(hand, { o: '01234', sm: '11111', di: 7, dc: 'が', ka: false });
  assert.deepEqual(w.sm, [false, true, false, false, false]); assert.equal(w.di, -1);
  assert.equal(E.cleanWord(hand, { o: '01234', sm: '00000', di: 2, dc: 'が' }).di, -1, 'は に が は組が違う');
  assert.equal(E.cleanWord(hand, { o: '01234', sm: '00000', di: 2, dc: 'は' }).di, -1, 'もとの字は使っていない');
  assert.equal(E.cleanWord(hand, { o: '01234', sm: '00000', di: 2, dc: 'ぱ' }).di, 2);
});
test('続けての早締め: to deal の1件と記録だけで言葉づくりの終わりまで進む・途中参加は最終順位に載る（出ていないラウンドは0点）', () => {
  const m = meta(3), R = Rec();
  let st = go(m, R);
  R.to(st); const s0 = st.deadline;
  for (const p of m.players) { R.ex(0, 0, p, '00000', s0 + 10); R.ex(0, 1, p, '00000', s0 + 20); R.word(0, p, {}, s0 + 30); }
  st = go(m, R);
  assert.equal(st.phase, 'rev'); assert.equal(st.start, s0 + 30);
  for (let g = 0; g < 40 && !(st.phase === 'res' && st.r === 0); g++) { R.to(st); st = go(m, R); }
  R.join('j1', st.start); R.to(st); st = go(m, R);
  assert.ok(st.RP[1].includes('j1'));
  for (let g = 0; g < 60 && st.phase !== 'final'; g++) { R.to(st); st = go(m, R); }
  const j = st.standings.find((x) => x.pid === 'j1');
  assert.ok(j, '最終順位に載る');
  assert.equal(st.results[0].j1, undefined, '出ていないラウンドは点なし');
  assert.equal(j.sum, st.results[1].j1.pts + st.results[2].j1.pts, '合計は出たラウンドの和（ラウンド1は0点）');
});
