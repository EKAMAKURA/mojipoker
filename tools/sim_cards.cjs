// 受付の試算（仕様 §12）: 手札5枚・交換2回で、短い辞書語・同じ字の役の出やすさ。使い方: node tools/sim_cards.cjs ../ひらがな麻雀/data/words.json
const W = require(process.argv[2]).words;
const SEED = 20261213, TRIALS = 5000;
let s = SEED; const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
const add = (str, n, d) => [...str].forEach(c => d.push(...Array(n).fill(c)));
const deck0 = [];
add('いうかきくこしたつとのまりるん', 3, deck0);
add('あえおけさすせちてなにはひふへほみめもやゆよられろわ', 2, deck0);
add('そぬねむを', 1, deck0);
add('がぎぐげござじずぜぞだぢづでどばびぶべぼ', 1, deck0);
add('ぱぴぷぺぽ', 1, deck0);
add('ー', 4, deck0); add('〇', 3, deck0); add('金玉笑子大小豚珍', 1, deck0);
const hira = t => t.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const SMALL = { 'っ': 'つ', 'ゃ': 'や', 'ゅ': 'ゆ', 'ょ': 'よ' };
const cardSet = new Set(deck0);
const base = {}; const V = 'かがきぎくぐけげこごさざしじすずせぜそぞただちぢつづてでとどはばひびふぶへべほぼ';
for (let i = 0; i < V.length; i += 2) base[V[i + 1]] = V[i];
'ぱぴぷぺぽ'.split('').forEach((c, i) => base[c] = 'はひふへほ'[i]);
const byLen = { 3: [], 4: [], 5: [] };
for (const w of W) {
  const r = [...hira(w.reading)].map(c => SMALL[c] || c);
  if (!byLen[r.length] || !r.every(c => cardSet.has(c) || base[c])) continue;
  byLen[r.length].push(r);
}
for (const k in byLen) byLen[k] = [...new Map(byLen[k].map(r => [r.slice().sort().join(''), r])).values()];
console.log('作れる言葉の組（3/4/5文字）', byLen[3].length, byLen[4].length, byLen[5].length);
const count = a => { const m = {}; a.forEach(c => m[c] = (m[c] || 0) + 1); return m; };
function canMake(hand, wd) { // 手札の一部で wd を作れるか（゛゜変換1回まで）
  const h = count(hand), need = [];
  for (const c of wd) { if (h[c] > 0) h[c]--; else need.push(c); }
  if (need.length === 0) return true;
  if (need.length > 1) return false;
  const nb = base[need[0]] || need[0];
  return Object.keys(h).some(k => h[k] > 0 && k !== need[0] && (base[k] || k) === nb);
}
const overlap = (hand, wd) => { const h = count(hand); let n = 0; for (const c of wd) if (h[c] > 0) { h[c]--; n++; } return n; };
const shuffle = () => { const d = deck0.slice(); for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; };
const has = (hand, L) => byLen[L].some(k => canMake(hand, k));
// (A) 4文字の言葉をねらう人
function playWord(L) {
  const deck = shuffle(); let hand = deck.splice(0, 5);
  for (let e = 0; e < 2 && !has(hand, L); e++) {
    let best = null, bo = -1;
    for (const k of byLen[L]) { const o = overlap(hand, k); if (o > bo) { bo = o; best = k; } }
    const h = count(best), keep = [], drop = [];
    for (const c of hand) { if (h[c] > 0) { h[c]--; keep.push(c); } else drop.push(c); }
    hand = keep.concat(deck.splice(0, drop.length));
  }
  return { 3: has(hand, 3), 4: has(hand, 4), 5: has(hand, 5) };
}
// (B) 同じ字をそろえる人（一番多い字を残し、残りを交換。2組あれば両方残す）
const shape = hand => Object.values(count(hand)).sort((a, b) => b - a);
function playSame() {
  const deck = shuffle(); let hand = deck.splice(0, 5);
  for (let e = 0; e < 2; e++) {
    const c = count(hand), sh = shape(hand);
    if (sh[0] >= 4 || (sh[0] === 3 && sh[1] === 2)) break;
    const keepSet = Object.keys(c).filter(k => c[k] >= 2);
    const keep = hand.filter(x => keepSet.includes(x)), drop = hand.length - keep.length;
    const k1 = keep.length ? keep : [hand[0]];
    hand = k1.concat(deck.splice(0, 5 - k1.length));
  }
  const sh = shape(hand);
  return { two: sh[0] >= 2 && sh[1] >= 2 && sh[0] < 3, three: sh[0] === 3 && sh[1] < 2, full: sh[0] === 3 && sh[1] === 2, four: sh[0] >= 4 };
}
const A = { 3: 0, 4: 0, 5: 0 }, B = { two: 0, three: 0, full: 0, four: 0 };
for (let t = 0; t < TRIALS; t++) { const a = playWord(4); for (const k in A) if (a[k]) A[k]++; }
for (let t = 0; t < TRIALS; t++) { const b = playSame(); for (const k in B) if (b[k]) B[k]++; }
const pct = n => (100 * n / TRIALS).toFixed(1) + '%';
console.log('seed', SEED, '試行', TRIALS);
console.log('(A) 4文字をねらう → 交換2回後に 4文字の言葉を含む', pct(A[4]), '／3文字を含む', pct(A[3]), '／5文字（ファイブカード）', pct(A[5]));
console.log('(B) 同じ字をねらう → ツーペア', pct(B.two), '／スリーカード', pct(B.three), '／フルハウス', pct(B.full), '／フォーカード以上', pct(B.four));
