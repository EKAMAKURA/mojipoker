/* もじもじポーカー: カード・役の判定・進行の再生（純粋な計算。仕様 docs/01_spec.md §2〜§5）
 * 全端末が同じ meta と記録から同じ状態を出す。端末の時刻・presence は見ない。
 * 辞書は dict.js（ブラウザでは window.MJDICT）。ブラウザでは window.MJE、Node では module.exports。 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;

  const ENGINE_VER = 1;
  const MIN_PLAYERS = 3, MAX_PLAYERS = 8, N_R = 3, HAND = 5, DRAW_BASE = 40, DRAW_EACH = 10;
  // 場面の長さ（ms）。GRACE は通信の遅れのぶん（画面の残り時間には入れない）。JOIN_GAP は途中参加の締め切り（§3）
  const T = { DEAL: 8000, LOTTERY: 3000, EX: 20000, BUILD: 30000, FLIP: 3500, REV: 15000, VOTE: 20000, RES: 15000, GRACE: 3000, JOIN_GAP: 1000 };
  const KINDS = ['next', 'to'];
  const SEED_MAX = 2147483647;

  // ---- カード（仕様 §2。原本 §2 の表の順） ----
  const CARDS = [];
  const add = (s, n) => { for (const c of Array.from(s)) for (let i = 0; i < n; i++) CARDS.push(c); };
  add('いうかきくこしたつとのまりるん', 3);
  add('あえおけさすせちてなにはひふへほみめもやゆよられろわ', 2);
  add('そぬねむを', 1);
  add('がぎぐげござじずぜぞだぢづでどばびぶべぼ', 1);
  add('ぱぴぷぺぽ', 1);
  add('ー', 4);
  add('〇', 3);
  add('金玉笑子大小豚珍', 1);
  const KANJI = '金玉笑子大小豚珍';
  const PII = '〇';
  const isKanji = (c) => KANJI.includes(c);
  const isPlain = (c) => !isKanji(c) && c !== PII; // ひらがな・ー（〇・漢字でない）

  // ---- かなの性質 ----
  const ROWS = { a: 'あいうえお', k: 'かきくけこ', s: 'さしすせそ', t: 'たちつてと', n: 'なにぬねの', h: 'はひふへほ', m: 'まみむめも', y: 'やゆよ', r: 'らりるれろ', w: 'わを' };
  const VOW = 'aiueo';
  const VOICED = 'がぎぐげござじずぜぞだぢづでどばびぶべぼ', SEMI = 'ぱぴぷぺぽ';
  const BASE_OF = {}; // 濁音・半濁音・小さい字 → もとの字
  Array.from(VOICED).forEach((c, i) => { BASE_OF[c] = 'かきくけこさしすせそたちつてとはひふへほ'[i]; });
  Array.from(SEMI).forEach((c, i) => { BASE_OF[c] = 'はひふへほ'[i]; });
  const SMALL = { つ: 'っ', や: 'ゃ', ゆ: 'ゅ', よ: 'ょ' };
  const BIG = { っ: 'つ', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ' };
  for (const [b, s] of Object.entries(SMALL)) BASE_OF[s] = b;
  const ROW_OF = {}, VOWEL_OF = {};
  for (const [row, s] of Object.entries(ROWS)) Array.from(s).forEach((c, i) => {
    ROW_OF[c] = row;
    VOWEL_OF[c] = row === 'y' ? 'auo'[i] : row === 'w' ? 'ao'[i] : VOW[i];
  });
  const rowOf = (c) => ROW_OF[BASE_OF[c] || c] || null; // ん・ー・〇・漢字は null
  const vowelOf = (c) => VOWEL_OF[BASE_OF[c] || c] || null;
  const isDakuten = (c) => VOICED.includes(c) || SEMI.includes(c);

  // ゛゜の変換（1ラウンド1枚。押すたびに順に）。か行・さ行・た行は [清, 濁]、は行は [清, 濁, 半濁]
  const CYCLE = {};
  Array.from('かきくけこさしすせそたちつてと').forEach((c, i) => { const v = VOICED[i]; CYCLE[c] = CYCLE[v] = [c, v]; });
  Array.from('はひふへほ').forEach((c, i) => { const cyc = [c, VOICED[15 + i], SEMI[i]]; for (const x of cyc) CYCLE[x] = cyc; });
  const canConvert = (c) => !!CYCLE[c];
  /** 変換の次の字（変換できない字は null） */
  function nextConv(c) { const cyc = CYCLE[c]; if (!cyc) return null; return cyc[(cyc.indexOf(c) + 1) % cyc.length]; }
  /** c を dc に変換してよいか（同じ組で、違う字） */
  const convOk = (c, dc) => !!CYCLE[c] && dc !== c && CYCLE[c].includes(dc);
  const canSmall = (c) => !!SMALL[c];
  const toKata = (c) => (/[ぁ-ゖ]/.test(c) ? String.fromCharCode(c.charCodeAt(0) + 0x60) : c);
  const HIRA_CARDS = new Set(CARDS.filter((c) => /[ぁ-ゖ]/.test(c)));
  /** 辞書の語に使える字（カード・変換・小さい字・ー で作れる） */
  const isMakeable = (c) => HIRA_CARDS.has(c) || !!BIG[c] || c === 'ー';

  // ---- お題（原本 §3） ----
  const ODAI = ['強そうな必殺技', 'おしゃれなカフェのメニュー', '絶対に食べたくない料理', '架空の妖怪の名前', '弱そうな怪獣の名前', '新しいお菓子の名前',
    '売れなさそうなバンドの名前', '聞いたことのない国の名前', '魔法の呪文', 'ゆるキャラの名前', '新しいスポーツの名前', 'おじいちゃんの口ぐせ',
    '謎の生き物の鳴き声', '流行りそうにない遊び', '効かなそうな薬の名前', '未来の乗り物の名前', '忍者の技の名前', '絶対に売れないおもちゃ',
    '宇宙人のあいさつ', '新しい祝日の名前', '変な校則', 'ペットにつけたくない名前', 'すぐ負けそうな力士の名前', '行きたくない遊園地の乗り物',
    '新しい恐竜の名前', '赤ちゃんが最初にしゃべった言葉', 'ラーメン屋の裏メニュー', '眠くなる呪文', 'お父さんの寝言', '新しい楽器の名前'];

  // ---- 乱数と山 ----
  /** 種から決まる乱数（mulberry32） */
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** ラウンド r の山（カード番号 0〜141 を切った並び） */
  function deckOf(seed, r) {
    const rnd = rng((seed ^ Math.imul(r + 1, 0x9E3779B1)) >>> 0);
    const d = CARDS.map((_, i) => i);
    for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const x = d[i]; d[i] = d[j]; d[j] = x; }
    return d;
  }
  const dealOf = (deck, j) => deck.slice(HAND * j, HAND * j + HAND);
  const drawOf = (deck, j, m) => deck[DRAW_BASE + DRAW_EACH * j + m];
  /** はじめるときのくじ（seed とお題3つ）。rnd: 0〜1 の乱数 */
  function drawStart(rnd) {
    const pool = ODAI.map((_, i) => i), odai = [];
    for (let k = 0; k < N_R; k++) odai.push(pool.splice(Math.min(pool.length - 1, Math.floor(rnd() * pool.length)), 1)[0]);
    return { seed: Math.floor(rnd() * SEED_MAX), odai };
  }

  // ---- 辞書 ----
  let DICT = null;
  function dict() {
    if (DICT) return DICT;
    const D = isNode ? require('./dict.js') : root.MJDICT;
    DICT = { w4: new Set(D && D.w4 ? D.w4.split(' ') : []), w5: new Set(D && D.w5 ? D.w5.split(' ') : []) };
    return DICT;
  }

  // ---- 言葉（仕様 §2・§3） ----
  const mask5 = /^[01]{5}$/; // 端末側の検査（ルールは [01] を5つ並べた形）
  /** 記録の word を確かめる（だめな項目だけ「使っていない」に戻す）。hand: 手札の字5つ（手札の位置の順） */
  function cleanWord(hand, raw) {
    const w = { o: [0, 1, 2, 3, 4], sm: [false, false, false, false, false], di: -1, dc: '', ka: false };
    if (!raw || typeof raw !== 'object') return w;
    if (typeof raw.o === 'string' && /^[0-4]{5}$/.test(raw.o) && new Set(raw.o).size === HAND) w.o = Array.from(raw.o).map(Number);
    if (Number.isInteger(raw.di) && raw.di >= 0 && raw.di < HAND && typeof raw.dc === 'string' && convOk(hand[raw.di], raw.dc)) { w.di = raw.di; w.dc = raw.dc; }
    const conv = hand.map((c, s) => (s === w.di ? w.dc : c));
    if (typeof raw.sm === 'string' && mask5.test(raw.sm)) w.sm = Array.from(raw.sm).map((x, s) => x === '1' && canSmall(conv[s]));
    w.ka = raw.ka === true;
    return w;
  }
  /** 手札の字と word から、並べた後の字5つ（判定に使う。ひらがな） */
  function wordChars(hand, w) {
    const conv = hand.map((c, s) => { let x = s === w.di ? w.dc : c; if (w.sm[s] && SMALL[x]) x = SMALL[x]; return x; });
    return w.o.map((s) => conv[s]);
  }
  /** 表示用の字（カタカナ表示なら漢字・〇以外をカタカナに） */
  const showChars = (chars, ka) => chars.map((c) => (ka ? toKata(c) : c));

  // ---- 役（仕様 §4） ----
  const YAKU = [
    { id: 'five', name: 'ファイブカード', pt: 3 },
    { id: 'kotoba', name: 'ことば入り', pt: 1 },
    { id: 'kaibun', name: '回文', pt: 3 },
    { id: 'daku', name: '濁点フラッシュ', pt: 3 },
    { id: 'gyo', name: '行ストレート', pt: 3 },
    { id: 'boin', name: '母音統一', pt: 2 },
    { id: 'nochange', name: 'ノーチェンジ', pt: 1 },
  ];
  const YAKU_BY = Object.fromEntries(YAKU.map((y) => [y.id, y]));
  const BONUS_MAX = 5;
  /** 言葉（字5つ）でつく役の id（ノーチェンジは除く。投票の後に足す） */
  function yakuOf(chars) {
    const D = dict(), out = [];
    const plain = (a) => a.every(isPlain);
    const five = plain(chars) && D.w5.has(chars.join(''));
    if (five) out.push('five');
    else if ([chars.slice(0, 4), chars.slice(1, 5)].some((a) => plain(a) && D.w4.has(a.join('')))) out.push('kotoba');
    if (chars[0] === chars[4] && chars[1] === chars[3]) out.push('kaibun');
    if (chars.every(isDakuten)) out.push('daku');
    const rows = chars.map(rowOf);
    if (rows.every((x) => x && x === rows[0])) out.push('gyo');
    const vs = chars.map(vowelOf);
    if (vs.every((x) => x && x === vs[0])) out.push('boin');
    return out;
  }
  const bonusOf = (ids) => Math.min(BONUS_MAX, ids.reduce((s, id) => s + YAKU_BY[id].pt, 0));

  // ---- meta ----
  /** meta が正しくなければ理由の文字列 */
  function badMeta(meta) {
    if (!meta) return 'meta';
    const ps = Array.from(meta.players || []), n = ps.length;
    if (n < MIN_PLAYERS || n > MAX_PLAYERS || new Set(ps).size !== n || !ps.every((p) => typeof p === 'string' && p)) return '参加者';
    if (ps[0] !== meta.host) return '親'; // はじめた人が先頭（仕様 §3）
    if (!Number.isInteger(meta.seed) || meta.seed < 0 || meta.seed > SEED_MAX) return 'くじ';
    const od = Array.from(meta.odai || []);
    if (od.length !== N_R || new Set(od).size !== N_R || !od.every((x) => Number.isInteger(x) && x >= 0 && x < ODAI.length)) return 'お題';
    if (typeof meta.createdAt !== 'number') return '時刻';
    return null;
  }

  // ---- 再生（仕様 §3） ----
  /** 場面の印 */
  function markOf(st) {
    if (st.phase === 'ex') return 'ex:' + st.r + ':' + st.k;
    if (st.phase === 'rev') return 'rev:' + st.r + ':' + st.i;
    if (st.phase === 'final') return 'final';
    return st.phase + ':' + st.r;
  }
  /** 場面の締め切り（これ以降の to が効く。final は null） */
  function deadlineOf(st) {
    const s = st.start;
    switch (st.phase) {
      case 'deal': return s + T.DEAL;
      case 'ex': return s + T.EX + T.GRACE;
      case 'build': return s + T.BUILD + T.GRACE;
      case 'rev': return s + T.FLIP + T.REV;
      case 'vote': return s + T.VOTE + T.GRACE;
      case 'res': return s + T.RES;
      default: return null;
    }
  }
  /** 画面に出す残り時間の終わり（GRACE を含めない） */
  function shownEnd(st) {
    const s = st.start;
    switch (st.phase) {
      case 'ex': return s + T.EX;
      case 'build': return s + T.BUILD;
      case 'vote': return s + T.VOTE;
      case 'rev': return s + T.FLIP + T.REV;
      case 'res': return s + T.RES;
      case 'deal': return s + T.DEAL;
      default: return null;
    }
  }

  /**
   * 記録から状態を出す。rec = { log[], ex{r:{k:{pid:raw}}}, word{r:{pid:raw}}, votes{r:{pid:raw}}, join{pid:raw} }
   * st.phase: 'deal'|'ex'|'build'|'rev'|'vote'|'res'|'final'。r（ラウンド）、k（交換の何回目）、i（発表の何人目）、start、deadline、mark、stopped
   * st.P: これまでの参加者全員（並び）、st.RP[r]: ラウンド r の参加者、st.parent[r]、st.order[r]: 発表の順、st.odai[r]
   * st.hand[pid]: 今のラウンドの手札（カード番号5つ、手札の位置の順）、st.drawn[pid]、st.changed[pid]、st.exDone[pid]（今の交換の場面で済んだか）
   * st.words[r][pid]: {w, chars, yaku[]}、st.wordDone[pid]、st.voteDone[pid]、st.results[r][pid]: {vote, n1, n2, yaku[], bonus, pts}、st.sum[pid]
   */
  function replay(meta, rec) {
    rec = rec || {};
    const st = { phase: 'deal', r: 0, k: 0, i: 0, start: meta && meta.createdAt, stopped: null, P: [], RP: [], parent: [], order: [], odai: [],
      names: {}, icons: {}, hand: {}, drawn: {}, changed: {}, exDone: {}, wordDone: {}, voteDone: {}, words: [], results: [], sum: {}, decks: [] };
    const bad = badMeta(meta);
    if (bad) { st.stopped = bad; return finish(st); }
    st.names = Object.assign({}, meta.names || {});
    st.icons = Object.assign({}, meta.icons || {});
    const first = meta.players.slice(); // はじめた人（host）が先頭
    st.P = first.slice();
    for (const p of st.P) st.sum[p] = 0;
    const log = rec.log || [];
    const exRec = rec.ex || {}, wordRec = rec.word || {}, voteRec = rec.votes || {};
    const joins = Object.entries(rec.join || {}).filter(([p, j]) => j && typeof j.t === 'number' && typeof p === 'string')
      .sort((a, b) => a[1].t - b[1].t || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

    const RPof = () => st.RP[st.r];
    const begin = (phase, t) => { st.phase = phase; st.start = t; };
    const inWindow = (t) => typeof t === 'number' && t >= st.start && t < deadlineOf(st);

    const beginRound = (t) => {
      const r = st.r;
      let rp;
      if (r === 0) rp = first.slice();
      else {
        rp = st.RP[r - 1].slice();
        for (const [p, j] of joins) {
          if (rp.length >= MAX_PLAYERS) break;
          if (rp.includes(p) || meta.players.includes(p) || !(j.t < t - T.JOIN_GAP)) continue;
          rp.push(p);
          if (!st.P.includes(p)) { st.P.push(p); st.sum[p] = 0; st.names[p] = String(j.name || '？').slice(0, 12); if (j.icon) st.icons[p] = j.icon; }
        }
      }
      st.RP[r] = rp;
      st.parent[r] = rp[r % rp.length];
      const pi = rp.indexOf(st.parent[r]);
      st.order[r] = rp.slice(pi + 1).concat(rp.slice(0, pi + 1)); // 親の次の人から、親が最後
      st.odai[r] = ODAI[meta.odai[r]];
      const deck = deckOf(meta.seed, r);
      st.decks[r] = deck;
      st.hand = {}; st.drawn = {}; st.changed = {};
      rp.forEach((p, j) => { st.hand[p] = dealOf(deck, j); st.drawn[p] = 0; st.changed[p] = false; });
      st.words[r] = {};
      begin('deal', t);
    };
    const handChars = (p) => st.hand[p].map((ci) => CARDS[ci]);

    // ---- 各場面の有効な記録 ----
    const validEx = () => {
      const raw = (exRec[st.r] || {})[st.k] || {}, out = {};
      for (const p of RPof()) { const x = raw[p]; if (x && typeof x.d === 'string' && mask5.test(x.d) && inWindow(x.t)) out[p] = x; }
      return out;
    };
    const validWord = () => {
      const raw = wordRec[st.r] || {}, out = {};
      for (const p of RPof()) { const x = raw[p]; if (x && typeof x === 'object' && inWindow(x.t)) out[p] = x; }
      return out;
    };
    const validVote = () => {
      const raw = voteRec[st.r] || {}, out = {}, rp = RPof();
      for (const p of rp) {
        const x = raw[p];
        if (!x || !inWindow(x.t) || typeof x.a !== 'string' || x.a === p || !rp.includes(x.a)) continue;
        const b = rp.length > 3 && typeof x.b === 'string' && x.b !== p && x.b !== x.a && rp.includes(x.b) ? x.b : null;
        out[p] = { a: x.a, b, t: x.t };
      }
      return out;
    };
    const validNow = () => (st.phase === 'ex' ? validEx() : st.phase === 'build' ? validWord() : st.phase === 'vote' ? validVote() : null);

    // ---- 場面の終わり ----
    const closeEx = (t) => {
      const v = validEx();
      for (const p of RPof()) {
        const x = v[p];
        if (!x || x.d.indexOf('1') < 0) continue;
        const j = RPof().indexOf(p), deck = st.decks[st.r];
        st.hand[p] = st.hand[p].map((ci, s) => (x.d[s] === '1' ? drawOf(deck, j, st.drawn[p]++) : ci));
        st.changed[p] = true;
      }
      if (st.k === 0) { st.k = 1; begin('ex', t); } else begin('build', t);
    };
    const closeBuild = (t) => {
      const v = validWord();
      for (const p of RPof()) {
        const hc = handChars(p), w = cleanWord(hc, v[p]), chars = wordChars(hc, w);
        st.words[st.r][p] = { w, cards: st.hand[p].slice(), chars, yaku: yakuOf(chars) };
      }
      st.i = 0;
      begin('rev', t);
    };
    const closeVote = (t) => {
      const v = validVote(), rp = RPof(), res = {};
      for (const p of rp) res[p] = { vote: 0, n1: 0, n2: 0 };
      for (const x of Object.values(v)) { res[x.a].vote += 2; res[x.a].n1 += 1; if (x.b) { res[x.b].vote += 1; res[x.b].n2 += 1; } }
      for (const p of rp) {
        const ids = st.words[st.r][p].yaku.slice();
        if (!st.changed[p] && res[p].n1 + res[p].n2 > 0) ids.push('nochange');
        res[p].yaku = ids;
        res[p].bonus = bonusOf(ids);
        res[p].pts = res[p].vote + res[p].bonus;
        st.sum[p] += res[p].pts;
      }
      st.results[st.r] = res;
      begin('res', t);
    };
    const advance = (t) => { // 時間切れ（to）・親の next で次へ
      switch (st.phase) {
        case 'deal': st.k = 0; begin('ex', t); break;
        case 'ex': closeEx(t); break;
        case 'build': closeBuild(t); break;
        case 'rev': if (st.i + 1 < st.order[st.r].length) { st.i += 1; begin('rev', t); } else begin('vote', t); break;
        case 'vote': closeVote(t); break;
        case 'res': if (st.r + 1 >= N_R) begin('final', t); else { st.r += 1; beginRound(t); } break;
        default: break;
      }
    };
    /** 全員の有効な記録がそろった時刻（そろっていなければ null） */
    const allIn = () => {
      const v = validNow();
      if (!v) return null;
      let mx = -Infinity;
      for (const p of RPof()) { if (!v[p]) return null; mx = Math.max(mx, v[p].t); }
      return mx;
    };
    const settle = (t) => {
      for (let guard = 0; guard < 20; guard++) {
        const c = allIn();
        if (c == null || c > t) return;
        advance(Math.max(c, st.start));
      }
    };

    beginRound(meta.createdAt);
    for (const a of log) {
      if (!a || typeof a.t !== 'number' || !KINDS.includes(a.k)) continue;
      settle(a.t);
      if (st.phase === 'final') break;
      if (a.f !== markOf(st)) continue;
      if (a.k === 'to') { if (a.t >= deadlineOf(st)) advance(a.t); continue; }
      if (st.phase === 'rev' && a.p === st.parent[st.r] && a.t >= st.start + T.FLIP) advance(a.t);
    }
    settle(Infinity);

    // 今の場面で済んだ人（画面の「えらび中／おわり」）
    const v = validNow();
    if (v) for (const p of RPof()) {
      if (st.phase === 'ex') st.exDone[p] = !!v[p];
      if (st.phase === 'build') st.wordDone[p] = !!v[p];
      if (st.phase === 'vote') st.voteDone[p] = !!v[p];
    }
    if (st.phase === 'final') st.standings = standings(st);
    return finish(st);
  }
  function finish(st) {
    st.mark = markOf(st);
    st.deadline = st.stopped ? null : deadlineOf(st);
    st.shownEnd = st.stopped ? null : shownEnd(st);
    return st;
  }

  /** 山札の残り（今のラウンド） */
  function deckLeft(st) {
    const rp = st.RP[st.r] || [];
    return CARDS.length - HAND * rp.length - rp.reduce((s, p) => s + (st.drawn[p] || 0), 0);
  }
  /** 自分の交換を当てた後の手札（記録が届いた直後に画面で見せる。再生の closeEx と同じ計算） */
  function handAfter(st, p, d) {
    const j = st.RP[st.r].indexOf(p), deck = st.decks[st.r];
    let m = st.drawn[p] || 0;
    return st.hand[p].map((ci, s) => (d[s] === '1' ? drawOf(deck, j, m++) : ci));
  }

  /** 順位をつける（多いほど上。同じなら同じ順位）。list: [{pid, score}] → place を足して返す（並びは安定） */
  function placeBy(list) {
    const idx = new Map(list.map((x, i) => [x, i]));
    list.sort((a, b) => b.score - a.score || idx.get(a) - idx.get(b));
    let place = 0;
    list.forEach((x, i) => { if (i === 0 || x.score !== list[i - 1].score) place = i + 1; x.place = place; });
    return list;
  }
  /** 最終の順位（全参加者）。[{pid, sum, place}] */
  const standings = (st) => placeBy(st.P.map((p) => ({ pid: p, score: st.sum[p] || 0, sum: st.sum[p] || 0 })));
  /** ラウンド r の順位（そのラウンドの点。同じなら参加者の並び）。[{pid, pts, place, ...results}] */
  function roundOrder(st, r) {
    const res = st.results[r];
    return placeBy(st.RP[r].map((p) => Object.assign({ pid: p, score: res[p].pts }, res[p])));
  }
  /** 殿堂入りに要る人数（D9。作った本人以外 n−1 人の半数以上） */
  const hallNeed = (n) => Math.max(1, Math.ceil((n - 1) / 2));
  /** 殿堂入りの押した人数（本人以外・そのラウンドの参加者だけ）。raw: hallVotes/{r}/{author} */
  const hallCount = (st, r, author, raw) => Object.keys(raw || {}).filter((p) => p !== author && (st.RP[r] || []).includes(p)).length;
  /** 役の名前の並び */
  const yakuNames = (ids) => ids.map((id) => YAKU_BY[id].name);

  const api = { ENGINE_VER, SEED_MAX, MIN_PLAYERS, MAX_PLAYERS, N_R, HAND, DRAW_BASE, DRAW_EACH, T, KINDS, CARDS, KANJI, PII, ODAI, YAKU, YAKU_BY, BONUS_MAX,
    isKanji, isPlain, rowOf, vowelOf, isDakuten, canConvert, nextConv, convOk, canSmall, SMALL, BIG, toKata, isMakeable,
    rng, deckOf, dealOf, drawOf, drawStart, dict, cleanWord, wordChars, showChars, yakuOf, bonusOf, badMeta,
    replay, markOf, deadlineOf, shownEnd, deckLeft, handAfter, standings, roundOrder, hallNeed, hallCount, yakuNames };
  if (isNode) module.exports = api;
  else root.MJE = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
