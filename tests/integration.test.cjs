// 模擬 RTDB に実ルール（台帳の全ゲーム分）を載せた結合試験（仕様 §3・§5・§7、受け入れ基準 5）
// 実行: node --experimental-eventsource --test tests/integration.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const F = require('../src/famnet.js');
const G = require('../src/game.js');
const E = require('../src/engine.js');
const { createMock } = require('./mock_rtdb.cjs');
const { combinedRules } = require(path.join(__dirname, '..', '..', 'ゲーム仕様書', 'tools', 'make_rules.cjs'));

const PASS = 'mojipoker結合試験の合言葉-0123456789';
let NOW = 1_000_000;
let mock, base, fk;
const lcg = (seed) => { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; };
test.before(async () => {
  fk = await F.familyKey(PASS);
  mock = createMock(combinedRules(fk), { clock: () => NOW });
  base = 'http://127.0.0.1:' + (await mock.listen());
});
test.after(() => mock.close());
test.afterEach(async () => { const c = tree().current; if (c) await G.Actions.abort(client(), c); });
const client = () => new F.DbClient(base, fk + '/' + G.ID);
const tree = () => ((mock.tree() || {})[fk] || {})[G.ID] || {};
const view = () => G.derive(tree());
const people = (n) => Array.from({ length: n }, (_, i) => ({ pid: 'p' + i, name: 'ひと' + i }));
const denied = (p) => assert.rejects(p, F.DeniedError);

/** 時間切れを duty どおりに書く */
async function timeout(db, skipHall) {
  const { table, st } = view();
  NOW = Math.max(NOW, st.deadline + G.TO_GRACE);
  const d = G.duty(tree(), table, st, NOW);
  if (skipHall && d && d.kind === 'hall') { assert.ok(await G.Actions.act(db, table.id, table.log.length, { p: 'p0', k: 'to', f: st.mark })); return; }
  assert.equal(d && d.kind, 'to', st.mark + ' で時間切れを書く');
  assert.ok(await G.Actions.act(db, table.id, d.n, { p: 'p0', k: 'to', f: d.f }));
}
/** 1ゲームを通す（全員が交換1回目に1枚こうかん、言葉は逆順＋カタカナ、投票は次の人に1番・その次に2番、全員が先頭の人に殿堂入り） */
async function playThrough(db) {
  for (let guard = 0; guard < 200; guard++) {
    const { table, st } = view();
    if (st.phase === 'final') return { table, st };
    const r = st.r, rp = st.RP[r];
    NOW += 50;
    if (st.phase === 'ex') { for (const p of rp) assert.ok(await G.Actions.exchange(db, table.id, r, st.k, p, st.k === 0 ? '10000' : '00000')); continue; }
    if (st.phase === 'build') { for (const p of rp) assert.ok(await G.Actions.word(db, table.id, r, p, { o: '43210', sm: '00000', di: -1, dc: '', ka: true })); continue; }
    if (st.phase === 'rev') {
      NOW = st.start + E.T.FLIP;
      if (st.i === 0) assert.ok(await G.Actions.stamp(db, table.id, r, rp[0], 0, 1, st.order[r][0]));
      assert.ok(await G.Actions.act(db, table.id, table.log.length, { p: st.parent[r], k: 'next', f: st.mark }));
      continue;
    }
    if (st.phase === 'vote') {
      for (let j = 0; j < rp.length; j++) assert.ok(await G.Actions.vote(db, table.id, r, rp[j], rp[(j + 1) % rp.length], rp.length > 3 ? rp[(j + 2) % rp.length] : null));
      continue;
    }
    if (st.phase === 'res') {
      for (const p of rp.slice(1)) assert.ok(await G.Actions.hallVote(db, table.id, r, rp[0], p));
      const v = view(), d = G.duty(tree(), v.table, v.st, NOW);
      assert.equal(d.kind, 'hall'); assert.equal(d.pid, rp[0]);
      assert.ok(await G.Actions.writeHall(db, v.table, v.st, d.r, d.pid));
      assert.equal(await G.Actions.writeHall(db, v.table, v.st, d.r, d.pid), false, '殿堂は一度だけ');
    }
    await timeout(db);
  }
  throw new Error('終わらない');
}

for (const n of [3, 8]) {
  test(n + '人で3ラウンド通し → 殿堂入り → もう一度', async () => {
    const db = client();
    const on = people(n);
    const tid = await G.Actions.start(db, tree(), on, 'p1', lcg(n), NOW);
    assert.ok(tid);
    let { table, st } = view();
    assert.equal(table.meta.host, 'p1'); assert.equal(st.parent[0], 'p1');
    const { st: fin, table: t2 } = await playThrough(db);
    st = fin; table = t2;
    assert.equal(st.standings.length, n);
    for (let r = 0; r < 3; r++) for (const p of st.RP[r]) assert.equal(st.results[r][p].vote, n > 3 ? 3 : 2, '1番2点＋2番1点（3人は1番だけ）');
    const hall = tree().hall;
    for (let r = 0; r < 3; r++) {
      const h = hall[G.hallKey(tid, r, st.RP[r][0])];
      assert.ok(h, 'ラウンド' + r + 'の殿堂');
      assert.equal(h.ka, true); assert.equal(h.w, st.words[r][st.RP[r][0]].chars.join(''));
    }
    assert.equal(G.duty(tree(), table, st, NOW), null);
    assert.equal(await G.Actions.after(db, tree(), table, st, 'again', 'p2', people(2), lcg(99), NOW), 'count', '2人では もう一度 しない');
    assert.equal(await G.Actions.after(db, tree(), table, st, 'again', 'p2', people(9), lcg(99), NOW), 'count', '9人では もう一度 しない');
    assert.ok(!view().table.after && view().st.phase === 'final', '人数がそろわないときは最終結果のまま（after を書かない）');
    const t3 =await G.Actions.after(db, tree(), table, st, 'again', 'p2', on, lcg(99), NOW);
    assert.ok(t3 && t3 !== tid);
    assert.equal(view().table.meta.host, 'p2', 'もう一度の親は押した人');
    assert.equal(await G.Actions.after(db, tree(), table, st, 'lobby', 'p0', on, lcg(1), NOW), false, 'after は一度だけ');
  });
}

test('2人・9人ははじめない', async () => {
  const db = client();
  await assert.rejects(G.Actions.start(db, tree(), people(2), 'p0', lcg(1), NOW));
  await assert.rejects(G.Actions.start(db, tree(), people(9), 'p0', lcg(1), NOW));
  // ルールでも拒否
  await denied(db.put('tables/zz/meta', { players: ['a', 'b'], names: {}, host: 'a', seed: 1, odai: [0, 1, 2], ver: 1, createdAt: F.SERVER_TIME }));
  await denied(db.put('tables/zz/meta', { players: ['a', 'b', 'c'], names: {}, host: 'b', seed: 1, odai: [0, 1, 2], ver: 1, createdAt: F.SERVER_TIME }), 'host が先頭でない');
  await denied(db.put('tables/zz/meta', { players: ['a', 'b', 'c'], names: {}, host: 'a', seed: 1, odai: [0, 1, 30], ver: 1, createdAt: F.SERVER_TIME }));
});

test('記録は一度だけ・決まっていない場所・形の違う記録・参加者でない人は拒否', async () => {
  const db = client();
  const tid = await G.Actions.start(db, tree(), people(3), 'p0', lcg(5), NOW);
  const T = 'tables/' + tid;
  await timeout(db);
  assert.ok(await G.Actions.exchange(db, tid, 0, 0, 'p0', '00000'));
  assert.equal(await G.Actions.exchange(db, tid, 0, 0, 'p0', '11111'), false, '交換は一度だけ');
  assert.equal(await G.Actions.exchange(db, tid, 0, 0, 'zz', '00000'), false, '参加者でない人');
  await denied(db.put(T + '/ex/0/0/p1', { d: '0000', t: F.SERVER_TIME }));
  await denied(db.put(T + '/ex/0/0/p1', { d: '00002', t: F.SERVER_TIME }));
  await denied(db.put(T + '/ex/3/0/p1', { d: '00000', t: F.SERVER_TIME }));
  await denied(db.put(T + '/ex/0/2/p1', { d: '00000', t: F.SERVER_TIME }));
  await denied(db.put(T + '/ex/0/0/p1', { d: '00000', t: 5 }));
  await denied(db.put(T + '/word/0/p1', { o: '01235', sm: '00000', di: -1, dc: '', ka: false, t: F.SERVER_TIME }));
  await denied(db.put(T + '/word/0/p1', { o: '01234', sm: '00000', di: 5, dc: '', ka: false, t: F.SERVER_TIME }));
  await denied(db.put(T + '/word/0/p1', { o: '01234', sm: '00000', di: 0, dc: 'がぎ', ka: false, t: F.SERVER_TIME }));
  await denied(db.put(T + '/word/0/p1', { o: '01234', sm: '00000', di: -1, dc: '', ka: false, z: 1, t: F.SERVER_TIME }));
  await denied(db.put(T + '/votes/0/p1', { t: F.SERVER_TIME }));
  await denied(db.put(T + '/stamps/0/p1/30', { s: 0, a: 'p0', t: F.SERVER_TIME }));
  await denied(db.put(T + '/stamps/0/p1/0', { s: 4, a: 'p0', t: F.SERVER_TIME }));
  await denied(db.put(T + '/stamps/0/zz/0', { s: 0, a: 'p0', t: F.SERVER_TIME }), '参加者でない人のスタンプ');
  await denied(db.put(T + '/join/j9', { name: 'x', t: 5 }), 'join の t が now でない');
  await denied(db.put(T + '/join/j9', { name: 'x', z: 1, t: F.SERVER_TIME }));
  await denied(db.put(T + '/junk', 1));
  await denied(db.put(T + '/meta/host', 'p2'));
  await denied(db.put('settings', { x: 1 }));
  assert.equal(await G.Actions.hallVote(db, tid, 0, 'p1', 'p1'), false, '本人は殿堂入りを押せない');
  assert.ok(await G.Actions.hallVote(db, tid, 0, 'p1', 'p2'));
  assert.equal(await G.Actions.hallVote(db, tid, 0, 'zz', 'p2'), false, '参加者でない人の言葉');
});

test('殿堂: current でないゲーム・名前の不一致は拒否、消すのはできる', async () => {
  const db = client();
  const tid = await G.Actions.start(db, tree(), people(3), 'p0', lcg(6), NOW);
  const good = { tid, r: 0, odai: 'お題', w: 'あいうえお', ka: false, name: 'ひと0', by: 'p0', pts: 3, vote: 2, yaku: '', t: F.SERVER_TIME };
  await denied(db.put('hall/' + tid + '_0_p1', good));
  await denied(db.put('hall/' + tid + '_0_p0', Object.assign({}, good, { by: 'zz' })));
  await denied(db.put('hall/' + tid + '_0_p0', Object.assign({}, good, { pts: 51 })));
  await denied(db.put('hall/zz_0_p0', Object.assign({}, good, { tid: 'zz' })));
  await denied(db.put('hall/' + tid + '_00_p0', good), 'キーの形の違い');
  await denied(db.put('hall/' + tid + '_1_p0', good), 'キーの r と中身の r の違い');
  await db.put('hall/' + tid + '_0_p0', good);
  await denied(db.put('hall/' + tid + '_0_p0', good));
  await db.remove('hall/' + tid + '_0_p0');
  assert.equal((tree().hall || {})[tid + '_0_p0'], undefined);
});

test('途中参加: join を書くと次のラウンドから参加し、記録が書ける', async () => {
  const db = client();
  const tid = await G.Actions.start(db, tree(), people(3), 'p0', lcg(7), NOW);
  assert.equal(await G.Actions.exchange(db, tid, 0, 0, 'j1', '00000'), false, 'join 前は書けない');
  NOW += 10;
  assert.ok(await G.Actions.join(db, tid, 'j1', 'あとから', '🐱'));
  assert.equal(await G.Actions.join(db, tid, 'j1', 'あとから'), false, 'join は一度だけ');
  for (let g = 0; g < 30 && !(view().st.r === 1); g++) await timeout(db);
  const { st } = view();
  assert.ok(st.RP[1].includes('j1')); assert.ok(!st.RP[0].includes('j1'));
  await timeout(db);
  assert.ok(await G.Actions.exchange(db, tid, 1, 0, 'j1', '00000'));
});

test('中止後は書けない・開演の同時押しは1つだけ・cleanup', async () => {
  const db = client();
  const [a, b] = await Promise.all([G.Actions.start(db, tree(), people(3), 'p0', lcg(1), NOW), G.Actions.start(db, tree(), people(3), 'p1', lcg(2), NOW)]);
  assert.equal([a, b].filter(Boolean).length, 1);
  const tid = a || b;
  assert.ok(await G.Actions.abort(db, tid));
  assert.equal(tree().current, undefined);
  assert.equal(await G.Actions.exchange(db, tid, 0, 0, 'p0', '00000'), false);
  // after のあと処理が止まったら cleanup
  const t2 = await G.Actions.start(db, tree(), people(3), 'p0', lcg(3), NOW);
  await db.put('tables/' + t2 + '/after', { k: 'lobby', by: 'p0', t: F.SERVER_TIME });
  const v = view();
  assert.equal(G.duty(tree(), v.table, v.st, NOW), null);
  assert.equal(G.duty(tree(), v.table, v.st, NOW + G.AFTER_STALL).kind, 'cleanup');
  assert.ok(await G.Actions.cleanup(db, t2));
  assert.equal(tree().current, undefined);
});

test('殿堂入り: ゲーム中に消しても書き直さない・最終結果の直後に もう一度 でも残る', async () => {
  const db = client();
  const tid = await G.Actions.start(db, tree(), people(3), 'p0', lcg(11), NOW);
  for (let g = 0; g < 60; g++) {
    const { st } = view();
    if (st.phase === 'final') break;
    if (st.phase === 'res' && st.r === 0) { assert.ok(await G.Actions.hallVote(db, tid, 0, 'p1', 'p2')); const v = view(); const d = G.duty(tree(), v.table, v.st, NOW); assert.equal(d.kind, 'hall'); assert.ok(await G.Actions.writeHall(db, v.table, v.st, d.r, d.pid)); await G.Actions.removeHall(db, G.hallKey(tid, 0, 'p1')); const v2 = view(); assert.notEqual((G.duty(tree(), v2.table, v2.st, NOW) || {}).kind, 'hall', '消しても書き直さない'); }
    if (st.phase === 'res' && st.r === 2) assert.ok(await G.Actions.hallVote(db, tid, 2, 'p2', 'p0'));
    await timeout(db, true);
  }
  const { table, st } = view();
  assert.equal(st.phase, 'final');
  assert.equal((tree().hall || {})[G.hallKey(tid, 2, 'p2')], undefined, 'まだ書かれていない');
  assert.ok(await G.Actions.after(db, tree(), table, st, 'again', 'p1', people(3), lcg(3), NOW));
  assert.ok(tree().hall[G.hallKey(tid, 2, 'p2')], 'after の前に書いた');
  assert.equal(tree().hall[G.hallKey(tid, 0, 'p1')], undefined);
  assert.equal(await G.Actions.hallVote(db, tid, 2, 'p0', 'p1'), false, '終わったゲームには押せない');
});
