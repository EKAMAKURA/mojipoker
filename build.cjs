// src/app.html に部品を埋め込んで public/index.html（公開する1ファイル）を作る
const fs = require('fs');
const path = require('path');
const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');
const FONT = require('./src/font.js'); // 字体（tools/make_font.cjs が作る。仕様 U2）
// 部品を足したら、ここと app.html の /*__名前__*/ を足す
const parts = {
  ICONS: read('src/icons.js'), FAMNET: read('src/famnet.js'), DICT: read('src/dict.js'), ENGINE: read('src/engine.js'),
  AUDIO: read('src/audio.js'), GAME: read('src/game.js'),
  // 字体の名前と OFL の全文（画面の「あそびかた」に出す）。字体そのものは CSS の @font-face に data: で入れる
  FONT: 'window.MJFONT = ' + JSON.stringify({ NAME: FONT.NAME, OFL: FONT.OFL }) + ';',
  FONTFACE: '@font-face { font-family: "MJDela"; src: url(data:font/woff2;base64,' + FONT.WOFF2 + ') format("woff2"); font-display: swap; }'
    + ' /* ' + FONT.NAME + ' (SIL Open Font License 1.1) */',
};
let out = read('src/app.html');
for (const [k, code] of Object.entries(parts)) {
  if (/<\/script/i.test(code) || /<\/style/i.test(code)) throw new Error(k + ' に </script か </style が含まれています');
  const mark = '/*__' + k + '__*/';
  if (out.split(mark).length !== 2) throw new Error('テンプレートの ' + mark + ' が1つではありません');
  out = out.replace(mark, () => code);
}
fs.mkdirSync(path.join(__dirname, 'public'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'public', 'index.html'), out);
console.log('built public/index.html (' + out.length + ' chars)');
