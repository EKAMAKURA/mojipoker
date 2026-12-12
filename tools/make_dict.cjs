// 辞書を作る（仕様 D16）: ひらがな麻雀の data/words.json（JMdict 2020・CC BY-SA）の読みから、
// カードで作れる4文字・5文字の言葉を取り出して src/dict.js に書く。
// 使い方: node tools/make_dict.cjs [words.json のパス]（既定は ../ひらがな麻雀/data/words.json）
const fs = require('fs');
const path = require('path');
const E = require('../src/engine.js');

const src = process.argv[2] || path.join(__dirname, '..', '..', 'ひらがな麻雀', 'data', 'words.json');
const W = JSON.parse(fs.readFileSync(src, 'utf8'));
const hira = (t) => t.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const out = { 4: new Set(), 5: new Set() };
for (const w of W.words) {
  const r = hira(String(w.reading || ''));
  const cs = Array.from(r);
  if (!out[cs.length]) continue;
  if (!cs.every((c) => E.isMakeable(c))) continue; // カードで作れない字（ぁ・ゔ など）を含む語は入れない
  out[cs.length].add(r);
}
const w4 = [...out[4]].sort(), w5 = [...out[5]].sort();
const body = '/* もじもじポーカーの辞書（仕様 D16）。tools/make_dict.cjs が作る。手で直さない。\n' +
  ' * 出典: JMdict（EDRDG, https://www.edrdg.org/jmdict/j_jmdict.html）, CC BY-SA（表示・継承）。\n' +
  ' * ひらがな麻雀の data/words.json（' + (W.source || 'JMdict') + '）の読みから、カードで作れる4文字・5文字の語を取り出した。\n' +
  ' * 4文字 ' + w4.length + '語、5文字 ' + w5.length + '語。 */\n' +
  '(function (root) {\n  var D = { w4: ' + JSON.stringify(w4.join(' ')) + ',\n    w5: ' + JSON.stringify(w5.join(' ')) + ' };\n' +
  "  if (typeof module !== 'undefined' && module.exports) module.exports = D; else root.MJDICT = D;\n" +
  "})(typeof globalThis !== 'undefined' ? globalThis : this);\n";
fs.writeFileSync(path.join(__dirname, '..', 'src', 'dict.js'), body);
console.log('wrote src/dict.js（4文字 ' + w4.length + '、5文字 ' + w5.length + '）');
