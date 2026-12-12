// 字体を取り寄せて src/font.js を作る（仕様 U2。一度だけ手で実行し、できた font.js をコミットする。build と verify はネットを使わない）
// Dela Gothic One（SIL Open Font License 1.1）から、使う字だけを Google Fonts の text= で絞って woff2 で受け取る。
// 使い方: node tools/make_font.cjs
const fs = require('fs');
const path = require('path');
const E = require('../src/engine.js');

// 見出し・カードに使う字（カードの字・カタカナ・小さい字・数字・見出しの文言・役・お題）
const HEADS = 'もじもじポーカー 結果発表 最終結果 優勝 殿堂 殿堂入り 今日の殿堂入り お題 交換 1回目 2回目 言葉づくり 発表 投票 次の人へ これで勝負 '
  + 'ラウンド 点 票 位 人 秒 枚 こうかん このまま すてる 配る 待合室 あそびかた はじめる もう一度 観戦中 自分の言葉 あと 考え中 '
  + 'わらった うまい えー ずるい ！？・＋×→（）「」 0123456789+-×!?';
const kana = (a, b) => { let s = ''; for (let c = a; c <= b; c++) s += String.fromCharCode(c); return s; };
const chars = new Set(Array.from(
  kana(0x3041, 0x3096) + kana(0x30A1, 0x30F6) + 'ー〇' + E.KANJI + HEADS
  + E.YAKU.map((y) => y.name).join('') + E.ODAI.join('')
  + 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'));
chars.delete(' ');
const text = Array.from(chars).sort().join('');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'; // woff2 を返してもらうため
const OFL_URL = 'https://raw.githubusercontent.com/google/fonts/main/ofl/delagothicone/OFL.txt';

(async () => {
  const cssUrl = 'https://fonts.googleapis.com/css2?family=Dela+Gothic+One&display=swap&text=' + encodeURIComponent(text);
  const css = await (await fetch(cssUrl, { headers: { 'User-Agent': UA } })).text();
  const urls = [...css.matchAll(/url\((https:[^)]+)\)\s*format\('woff2'\)/g)].map((m) => m[1]);
  if (urls.length !== 1) throw new Error('woff2 の URL が1つではありません: ' + urls.length + '\n' + css.slice(0, 500));
  const font = Buffer.from(await (await fetch(urls[0])).arrayBuffer());
  if (font.slice(0, 4).toString('latin1') !== 'wOF2') throw new Error('woff2 ではありません');
  const ofl = await (await fetch(OFL_URL)).text();
  if (!/SIL OPEN FONT LICENSE/i.test(ofl) || !/Dela Gothic/i.test(ofl)) throw new Error('OFL の本文が取れません');
  const out = '/* もじもじポーカー: 見出し・カードの字体（tools/make_font.cjs が作る。手で書き換えない）\n'
    + ' * Dela Gothic One（' + text.length + '字に絞ったもの）。取得: ' + new Date().toISOString().slice(0, 10) + ' Google Fonts\n'
    + ' * ライセンス: SIL Open Font License 1.1（全文は OFL）。 */\n'
    + '(function (root) {\n'
    + "  const api = { NAME: 'Dela Gothic One', CHARS: " + JSON.stringify(text) + ",\n"
    + "    WOFF2: '" + font.toString('base64') + "',\n"
    + '    OFL: ' + JSON.stringify(ofl.replace(/\r\n/g, '\n')) + ' };\n'
    + "  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MJFONT = api;\n"
    + "})(typeof globalThis !== 'undefined' ? globalThis : this);\n";
  fs.writeFileSync(path.join(__dirname, '..', 'src', 'font.js'), out);
  console.log('src/font.js: ' + text.length + '字, woff2 ' + font.length + ' bytes, OFL ' + ofl.length + ' chars');
})().catch((e) => { console.error(e); process.exit(1); });
