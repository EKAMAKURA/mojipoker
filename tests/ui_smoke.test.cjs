// 画面コードの通し試験（ブラウザ無しで実行するため、最小限の DOM 代役を使う。仕様 §8、受け入れ基準 6）
// public/index.html の script をそのまま人数分の独立した環境で動かす。DOM 代役は体内時計王の試験と同じもの。模擬の AudioContext で、鳴らした音の数を数える。
// 時計: 画面の Date と模擬サーバーの時計を同じ「ずらし量 SHIFT」で進める（時間切れは画面の当番が書く）。
// 実行: node --experimental-eventsource --test tests/ui_smoke.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const F = require('../src/famnet.js');
const G = require('../src/game.js');
const E = require('../src/engine.js');
const { createMock } = require('./mock_rtdb.cjs');
const { combinedRules } = require(path.join(__dirname, '..', '..', 'ゲーム仕様書', 'tools', 'make_rules.cjs'));

let SHIFT = 0;
const RealDate = Date;
class ShiftDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + SHIFT); }
  static now() { return RealDate.now() + SHIFT; }
}

// ---- DOM 代役 ----
class Text { constructor(t) { this.nodeType = 3; this.data = String(t); this.parent = null; } get textContent() { return this.data; } }
class El {
  constructor(tag) { this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = {}; this.children = []; this.parent = null; this.ls = {}; this.style = {}; this.value = ''; this.checked = false; this.disabled = false; this._cls = new Set(); }
  get className() { return [...this._cls].join(' '); }
  set className(v) { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
  get classList() { const s = this._cls; return { toggle: (c, on) => (on ?? !s.has(c)) ? s.add(c) : s.delete(c), add: (c) => s.add(c), contains: (c) => s.has(c) }; }
  get id() { return this.attrs.id; }
  set id(v) { this.attrs.id = v; }
  get parentElement() { return this.parent; }
  set innerHTML(v) { this.children = []; this.html = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  setAttribute(k, v) { if (k === 'value') this.value = v; else if (k === 'disabled') this.disabled = true; else if (k === 'class') this.className = v; this.attrs[k] = String(v); }
  get textContent() { return this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.replaceChildren(new Text(v)); }
  append(...xs) { for (const x of xs) { const n = (x == null || typeof x !== 'object') ? new Text(String(x)) : x; n.parent = this; this.children.push(n); } }
  replaceChildren(...xs) { this.children = []; this.append(...xs); }
  addEventListener(t, f) { (this.ls[t] = this.ls[t] || []).push(f); }
  fire(t, ev) { for (const f of this.ls[t] || []) f(Object.assign({ type: t, target: this, preventDefault() {}, isComposing: false }, ev)); }
  all() { const out = []; const rec = (n) => { for (const c of n.children) if (c.nodeType === 1) { out.push(c); rec(c); } }; rec(this); return out; }
}
const isLocalUrl = (u) => { const h = new URL(String(u)).hostname; return h === '127.0.0.1' || h === 'localhost'; };
const localOnlyFetch = (u, o) => { if (!isLocalUrl(u)) throw new Error('試験で外部に接続しようとしました: ' + u); return globalThis.fetch(u, o); };
class LocalOnlyEventSource extends globalThis.EventSource {
  constructor(u, o) { if (!isLocalUrl(u)) throw new Error('試験で外部に接続しようとしました: ' + u); super(u, o); }
}
/** 模擬の AudioContext（いつも running。音源を start した回数を数える） */
function makeAudio(counter) {
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  const node = (x) => Object.assign({ connect(d) { return d; } }, x || {});
  const src = (x) => node(Object.assign({ start() { counter.n++; }, stop() {} }, x));
  return class MockAudio {
    constructor() { this.state = 'running'; this.sampleRate = 48000; this.destination = node(); }
    get currentTime() { return ShiftDate.now() / 1000; }
    resume() { return Promise.resolve(); }
    createGain() { return node({ gain: param() }); }
    createOscillator() { return src({ frequency: param() }); }
    createBiquadFilter() { return node({ frequency: param(), Q: param() }); }
    createBuffer(c, n) { return { sampleRate: 48000, getChannelData: () => new Float32Array(n) }; }
    createBufferSource() { return src({}); }
  };
}
function makeEnv(origin, errors, label) {
  const store = new Map();
  const body = new El('body');
  const appEl = new El('div'); appEl.attrs.id = 'app';
  const toastEl = new El('div'); toastEl.attrs.id = 'toast';
  body.append(appEl, toastEl);
  const timers = [];
  const u = new URL(origin);
  const loc = { hash: u.hash, search: u.search, pathname: u.pathname, origin: u.origin, hostname: u.hostname, href: u.href, reload() {} };
  const ctx = {
    console: { log() {}, warn() {}, error: (...a) => errors.push(label + ': ' + a.map((x) => (x && x.stack) || x).join(' ')) },
    document: {
      createElement: (t) => new El(t), createTextNode: (t) => new Text(t),
      getElementById: (id) => body.all().find((e) => e.id === id) || null,
      addEventListener() {}, visibilityState: 'visible', body,
    },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    location: loc,
    history: { replaceState: () => { loc.hash = ''; } },
    navigator: {},
    confirm: () => true, prompt: () => {},
    setTimeout, clearTimeout, clearInterval,
    setInterval: (f, ms) => { const t = setInterval(f, ms); timers.push(t); return t; },
    Date: ShiftDate, performance: { now: () => ShiftDate.now() },
    URL, URLSearchParams, TextEncoder, TextDecoder, crypto: globalThis.crypto, atob, btoa, fetch: localOnlyFetch, EventSource: LocalOnlyEventSource,
    addEventListener() {},
  };
  ctx.sounds = { n: 0 };
  ctx.AudioContext = makeAudio(ctx.sounds);
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  return { ctx, appEl, toastEl, store, stop: () => timers.forEach(clearInterval) };
}

const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((x) => x[1]);
async function until(fn, label, ms = 8000) {
  const t0 = RealDate.now();
  while (RealDate.now() - t0 < ms) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 15)); }
  throw new Error('timeout: ' + label);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const btn = (env, re) => env.appEl.all().find((e) => e.tagName === 'BUTTON' && re.test(e.textContent) && !e.disabled && e.style.display !== 'none');
const anyBtn = (env, re) => env.appEl.all().find((e) => e.tagName === 'BUTTON' && re.test(e.textContent));
const has = (env, re) => re.test(env.appEl.textContent);
const cds = (env) => env.appEl.all().filter((e) => e.className.split(' ').includes('cd') && e.parent && e.parent.className.split(' ').includes('hand'));
const noJunk = (users, where) => users.forEach((u) => assert.ok(!/null|undefined|NaN|\[object/.test(u.appEl.textContent), where + ': ' + u.name + ' の画面に null/undefined/NaN: ' + u.appEl.textContent.slice(0, 300)));

test('画面: 3人で 入口→待合室→3ラウンド（交換・言葉づくり・発表・投票・結果・殿堂入り）→最終結果→殿堂→もう一度→中止。観戦と途中参加', { timeout: 240000 }, async () => {
  const PASS = 'ui-mojipoker-pass-0123456789';
  const fk = await F.familyKey(PASS);
  const mock = createMock(combinedRules(fk), { clock: () => ShiftDate.now() });
  const dbPort = await mock.listen();
  const db = encodeURIComponent('http://127.0.0.1:' + dbPort);
  const errors = [];
  // seed=3: はは（親・先頭）の最初の手札は「た小るんゆ」（た＝゛゜にできる、ゆ＝小さい字にできる）
  const origin = 'http://127.0.0.1:8080/mojipoker/?db=' + db + '&seed=3#' + encodeURIComponent(PASS);
  const mkUser = (name, soundOff) => {
    const env = makeEnv(origin, errors, name);
    env.name = name;
    if (soundOff) env.store.set('mojipoker.sound', 'off');
    for (const s of scripts) vm.runInContext(s, env.ctx, { filename: 'index.html' });
    return env;
  };
  const enter = async (u) => {
    assert.ok(has(u, /もじもじポーカー/) && has(u, /JMdict/), '入口: ' + u.name);
    u.appEl.all().find((e) => e.tagName === 'INPUT').value = u.name;
    btn(u, /待合室へ/).fire('click');
  };
  const users = [mkUser('はは'), mkUser('ちち'), mkUser('むすこ', true)];
  const [mom, dad, son] = users;
  let kid = null; // 途中から来る人（観戦→次のラウンドから参加）
  const all = () => users.concat(kid ? [kid] : []);
  const onUnhandled = (e) => errors.push('unhandled: ' + (e && e.stack || e));
  process.on('unhandledRejection', onUnhandled);
  const server = () => ((mock.tree() || {})[fk] || {})[G.ID] || {};
  const view = () => G.derive(server());
  const jumpTo = (serverT) => { const d = serverT - ShiftDate.now(); if (d > 0) SHIFT += d; };
  const pidOf = (u) => u.store.get('tu.pid');
  const refreshPresence = async () => {
    for (const u of all()) await fetch('http://127.0.0.1:' + dbPort + '/' + fk + '/' + G.ID + '/presence/' + pidOf(u) + '.json', { method: 'PUT', body: JSON.stringify({ name: u.name, lastSeen: { '.sv': 'timestamp' } }) });
    await sleep(150);
  };
  /** 場面の締め切りを過ぎるまで時計を進め、当番の to で次の場面へ */
  const timeout = async (label) => {
    const st = view().st, mark = st.mark, r = st.r;
    jumpTo(st.deadline + G.TO_GRACE + 50);
    await until(() => { const v = view().st; return v.mark !== mark || v.r !== r; }, '時間切れ: ' + label);
  };
  try {
    // ---- 入口 → 待合室 ----
    for (const u of users) await enter(u);
    await until(() => users.every((u) => has(u, /あつまった人　3人/) && btn(u, /はじめる（3人）/)), '待合室に3人・はじめるが押せる');
    noJunk(users, '待合室');
    btn(mom, /はじめる（3人）/).fire('click');
    await until(() => view().table && users.every((u) => has(u, /お題のくじ/)), 'お題のくじ');
    const tid = view().table.id;
    const meta = view().table.meta;
    const [P0, P1, P2] = F.asArray(meta.players);
    assert.equal(meta.host, pidOf(mom)); assert.equal(P0, pidOf(mom), 'はじめた人が先頭');
    let st = view().st;

    // ---- 配る ----
    jumpTo(st.start + E.T.LOTTERY + 10);
    await until(() => users.every((u) => has(u, /カードを配ります/) && cds(u).length === 5), 'カードが配られる');
    assert.equal(cds(mom).map((e) => e.textContent).join(''), 'た小るんゆ', 'はは の手札（seed=3）');
    assert.ok(has(mom, new RegExp(st.odai[0])), 'お題');
    await timeout('配る');

    // ---- 交換1回目: はは は2枚こうかん、ほかは このまま ----
    await until(() => users.every((u) => has(u, /交換 1回目/) && btn(u, /このまま/)), '交換1回目');
    // 途中から来た人は観戦（手札なし・音なし。D12）
    kid = mkUser('まご');
    await enter(kid);
    await until(() => has(kid, /観戦中/) && btn(kid, /次のラウンドから参加/), '観戦の画面');
    assert.equal(cds(kid).length, 0, '観戦の端末に手札は出ない');
    assert.ok(has(mom, /山札 残り127枚/), '山札の残り（142−15）');
    cds(mom)[1].fire('click'); cds(mom)[2].fire('click');
    await until(() => btn(mom, /2枚こうかん/), '2枚こうかん');
    btn(mom, /2枚こうかん/).fire('click');
    await until(() => has(dad, /はは.*おわり/), 'ほかの人の画面に「おわり」');
    btn(dad, /このまま/).fire('click'); btn(son, /このまま/).fire('click');
    await until(() => view().st.phase === 'ex' && view().st.k === 1, '早締めで交換2回目');
    st = view().st;
    assert.equal(st.drawn[P0], 2);
    const momHand = st.hand[P0].map((ci) => E.CARDS[ci]);
    assert.equal(momHand[0], 'た'); assert.equal(momHand[4], 'ゆ');
    await until(() => cds(mom).map((e) => e.textContent).join('') === momHand.join('') && has(mom, /山札 残り125枚/), '交換後の手札と山札');
    for (const u of users) { await until(() => btn(u, /このまま/), '2回目 このまま'); btn(u, /このまま/).fire('click'); }
    await until(() => view().st.phase === 'build', '早締めで言葉づくり');

    // ---- 言葉づくり: はは は 並べ替え・小さい字・゛゜・カタカナ、むすこ はすぐ勝負、ちち は残り0秒で自動送信（D6） ----
    await until(() => users.every((u) => has(u, /言葉づくり/) && cds(u).length === 5), '言葉づくりの画面');
    const sel = () => cds(mom).findIndex((e) => e.classList.contains('sel'));
    const pick = async (pos) => { if (sel() >= 0) cds(mom)[sel()].fire('click'); cds(mom)[pos].fire('click'); await until(() => sel() === pos, '選ぶ ' + pos); };
    cds(mom)[0].fire('click'); cds(mom)[1].fire('click'); // 2枚を順にタップで入れ替え（o = 10234）
    await until(() => cds(mom)[0].textContent === momHand[1] && cds(mom)[1].textContent === momHand[0], '入れ替え');
    await pick(4); // ゆ
    btn(mom, /小さい「っ」にする/).fire('click');
    await until(() => cds(mom)[4].textContent === 'ゅ', '小さい字');
    await pick(1); // た（入れ替えで2枚目）
    btn(mom, /゛゜を変える（あと1回）/).fire('click');
    await until(() => cds(mom)[1].textContent.startsWith('だ') && has(mom, /あと0回/), '゛゜');
    btn(mom, /カタカナで見せる/).fire('click');
    await until(() => cds(mom)[1].textContent.startsWith('ダ'), 'カタカナ');
    btn(mom, /これで勝負/).fire('click');
    // むすこ は「しいんろび」→ 並べ替えと び→ぴ→ひ で「ひろいんし」（ことば入り）。光る役を確かめる
    assert.equal(cds(son).map((e) => e.textContent).join(''), 'しいんろび', 'むすこ の手札（seed=3）');
    const target = [4, 3, 1, 2, 0], cur = [0, 1, 2, 3, 4];
    for (let i = 0; i < 5; i++) {
      const j = cur.indexOf(target[i]);
      if (j === i) continue;
      cds(son)[i].fire('click'); cds(son)[j].fire('click'); cds(son)[j].fire('click'); // 選ぶ→入れ替え→選び直しを外す
      [cur[i], cur[j]] = [cur[j], cur[i]];
    }
    await until(() => cds(son).map((e) => e.textContent).join('') === 'びろいんし', 'むすこ の並べ替え');
    cds(son)[0].fire('click');
    btn(son, /゛゜を変える/).fire('click'); btn(son, /゛゜を変える/).fire('click');
    await until(() => cds(son)[0].textContent.startsWith('ひ'), 'び→ぴ→ひ');
    const litOf = (u) => u.appEl.all().filter((e) => e.tagName === 'SPAN' && e.className === 'on' && / \+\d$/.test(e.textContent)).map((e) => e.textContent.replace(/ \+\d$/, ''));
    assert.deepEqual(litOf(son), ['ことば入り'], '光る役');
    assert.ok(has(son, /辞書にある4文字の言葉が入っている/));
    btn(son, /これで勝負/).fire('click');
    await until(() => { const w = server().tables[tid].word; return w && w[0] && w[0][P0] && w[0][pidOf(son)]; }, '2人の言葉');
    const momW = server().tables[tid].word[0][P0];
    assert.deepEqual({ o: momW.o, sm: momW.sm, di: momW.di, dc: momW.dc, ka: momW.ka }, { o: '10234', sm: '00001', di: 0, dc: 'だ', ka: true });
    assert.deepEqual(litOf(mom), E.yakuNames(E.yakuOf(E.wordChars(momHand, E.cleanWord(momHand, momW)))), '光る役は判定どおり');
    assert.equal(server().tables[tid].word[0][pidOf(son)].o, '43120');
    assert.ok(!btn(mom, /これで勝負/) && cds(mom).every((e) => !e.ls.click), '送った後は並べ替えられない');
    // ちち は並べ替えだけして放っておく → 残り0秒の並びが自動で送られる（D6）
    cds(dad)[0].fire('click'); cds(dad)[1].fire('click');
    await until(() => has(mom, /あと1人が考え中/), 'あと1人');
    jumpTo(view().st.shownEnd + 100);
    await until(() => view().st.phase === 'rev', 'ちち の自動送信で早締め（D6）');
    st = view().st;
    assert.equal(server().tables[tid].word[0][pidOf(dad)].o, '10234', 'ちち の残り0秒の並びが自動で送られた');
    const momChars = st.words[0][P0].chars;
    const kata = E.showChars(momChars, true).join('');
    assert.ok(/ダ/.test(kata) && /ュ/.test(kata), 'カタカナの見た目: ' + kata);

    // ---- 発表: 親（はは）が最後。めくる前は「次の人へ」を押せない。スタンプ ----
    assert.deepEqual(st.order[0], [P1, P2, P0]);
    for (let i = 0; i < 3; i++) {
      st = view().st;
      await until(() => all().every((u) => has(u, new RegExp('発表 ' + (i + 1) + '/3'))), '発表 ' + (i + 1));
      assert.ok(anyBtn(mom, /次の人へ|投票へ/).disabled, 'めくり終わるまで押せない');
      assert.ok(!anyBtn(dad, /次の人へ|投票へ/), '親にだけ「次の人へ」');
      jumpTo(st.start + E.T.FLIP + 20);
      await until(() => cds(mom).every((e) => !e.classList.contains('back')) && btn(mom, /次の人へ|投票へ/), 'めくり終わり');
      if (i === 0) {
        btn(son, /わらった/).fire('click');
        await until(() => mom.appEl.all().some((e) => e.className === 'float' && /わらった　むすこ/.test(e.textContent)), 'スタンプがふわっと出る');
        assert.ok(!btn(kid, /わらった/), '観戦の人はスタンプを押せない');
        // 発表の場面でも、観戦の人は「次のラウンドから参加」を押せる（D3）
        btn(kid, /次のラウンドから参加/).fire('click');
        await until(() => server().tables[tid].join && server().tables[tid].join[pidOf(kid)], '参加の記録');
        await until(() => has(kid, /次のラウンドから参加します/), '参加の予約の表示');
      }
      if (i === 2) assert.ok(all().every((u) => has(u, new RegExp(kata))), 'カタカナ表示が発表で同じ見た目');
      btn(mom, /次の人へ|投票へ/).fire('click');
      await until(() => view().st.mark !== st.mark, '次の人へ');
    }

    // ---- 投票（3人は1番だけ）。ちち は選んだまま残り0秒で自動送信（D17） ----
    await until(() => users.every((u) => has(u, /いちばん面白い言葉をタップ/)), '投票の画面');
    const voteBtn = (u, who) => u.appEl.all().find((e) => e.tagName === 'BUTTON' && e.className.startsWith('vote') && new RegExp(who).test(e.textContent));
    assert.ok(!voteBtn(mom, 'あなた'), '自分の言葉は出ない');
    voteBtn(mom, 'むすこ').fire('click'); btn(mom, /これで投票/).fire('click');
    voteBtn(son, 'はは').fire('click'); btn(son, /これで投票/).fire('click');
    voteBtn(dad, 'はは').fire('click');
    await until(() => voteBtn(dad, 'はは').className.includes('on1'), '1番の印');
    jumpTo(view().st.shownEnd + 100);
    await until(() => view().st.phase === 'res', 'ちち の自動投票で早締め（D17）');
    st = view().st;
    assert.equal(st.results[0][P0].vote, 4); assert.equal(st.results[0][pidOf(son)].vote, 2);

    // ---- 結果発表: 殿堂入り！（3人なら本人以外1人で殿堂へ。D9） ----
    await until(() => all().every((u) => has(u, /結果発表！/) && has(u, /自分の言葉|票 /)), '結果発表');
    assert.ok(has(mom, /自分の言葉/) && has(mom, new RegExp(kata)), '自分の言葉・カタカナ');
    const hallBtn = (u, who) => u.appEl.all().find((e) => e.tagName === 'BUTTON' && /殿堂入り/.test(e.textContent) && e.parent && new RegExp(who).test(e.parent.textContent));
    assert.ok(hallBtn(mom, '自分の言葉').disabled, '自分の言葉には押せない');
    hallBtn(son, kata).fire('click');
    const hk = G.hallKey(tid, 0, P0);
    await until(() => server().hall && server().hall[hk] && server().tables[tid].hallMade, '殿堂に書かれる');
    assert.equal(server().hall[hk].ka, true);
    await until(() => has(mom, /🏆 殿堂入り 1/), '殿堂入りの表示');
    noJunk(all(), '結果発表');
    const kidSounds = kid.ctx.sounds.n;
    assert.equal(kidSounds, 0, '観戦の端末は鳴らさない（D12）');
    assert.equal(son.ctx.sounds.n, 0, '音なしの端末は鳴らさない（D11）');
    assert.ok(mom.ctx.sounds.n > 10, '音ありの端末は鳴る: ' + mom.ctx.sounds.n);

    // ---- ラウンド2・3: まご が参加（4人）。あとは時間切れで進める ----
    await timeout('結果発表');
    st = view().st;
    assert.equal(st.r, 1); assert.deepEqual(st.RP[1], [P0, P1, P2, pidOf(kid)], '途中参加（D3）');
    jumpTo(st.start + E.T.LOTTERY + 10);
    await until(() => has(kid, /カードを配ります/) && cds(kid).length === 5, 'まご に手札');
    for (let guard = 0; guard < 40 && view().st.phase !== 'final'; guard++) await timeout(view().st.mark);
    assert.equal(view().st.phase, 'final');

    // ---- 最終結果 ----
    await until(() => all().every((u) => has(u, /最終結果/) && has(u, /今日の殿堂入り/) && btn(u, /もう一度/)), '最終結果');
    st = view().st;
    assert.equal(st.standings.length, 4, '途中参加の人も最終順位に');
    assert.ok(has(mom, new RegExp(kata)), '今日の殿堂入り（カタカナ）');
    noJunk(all(), '最終結果');

    // ---- 殿堂（カタカナの見た目・消すは本人だけ） ----
    btn(dad, /殿堂を見る/).fire('click');
    await until(() => has(dad, /殿堂/) && has(dad, new RegExp(kata)), '殿堂のページ');
    assert.ok(!anyBtn(dad, /^消す$/), '本人以外に「消す」は出ない');
    btn(dad, /もどる/).fire('click');
    await until(() => has(dad, /最終結果/), '殿堂からもどる');

    // ---- もう一度（待合室に見えている人と押した人。親は押した人。D15）→ 中止 ----
    await refreshPresence();
    btn(son, /もう一度/).fire('click');
    await until(() => view().table && view().table.id !== tid, 'もう一度');
    const m2 = view().table.meta;
    assert.equal(m2.host, pidOf(son)); assert.equal(F.asArray(m2.players)[0], pidOf(son));
    assert.equal(F.asArray(m2.players).length, 4);
    assert.ok(server().hall[hk], 'もう一度でも殿堂入りは残る');
    await until(() => all().every((u) => has(u, /お題のくじ/)), 'もう一度のくじ');
    btn(mom, /ゲームを中止/).fire('click');
    await until(() => all().every((u) => has(u, /あつまった人/)), '中止で待合室へ');

    // ---- 殿堂: 本人は消せる ----
    btn(mom, /殿堂を見る/).fire('click');
    await until(() => btn(mom, /^消す$/), '本人には「消す」');
    btn(mom, /^消す$/).fire('click');
    await until(() => !server().hall || !server().hall[hk], '殿堂を消す');
    await until(() => has(mom, /まだ殿堂入りはありません/), '殿堂が空');
    noJunk(all(), '殿堂');
    assert.deepEqual(errors, [], '画面のエラー');
  } finally {
    process.off('unhandledRejection', onUnhandled);
    all().forEach((u) => u.stop());
    await sleep(50);
    mock.close();
  }
});
