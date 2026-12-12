// 公開ファイルの検査: 外部参照なし・script の構文・ホームへ戻るリンク
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const bad = html.match(/\s(src|href)=["']?(https?:)?\/\/[^"'\s>]+/gi) || [];
if (bad.length) { console.error('外部参照があります:', bad); process.exit(1); }
if (/@import|url\(\s*["']?https?:/i.test(html)) { console.error('CSS に外部参照があります'); process.exit(1); }
if (!/<a class="home" href="\/"/.test(html)) { console.error('ホームへ戻るリンク（🏠）がありません'); process.exit(1); }
if (/\/\*__[A-Z]+__\*\//.test(html)) { console.error('埋め込まれていない部品の印が残っています'); process.exit(1); }
// 字体（仕様 U2・§9-1）: data: で埋め込み、OFL の著作権表示と全文がある
if (!/@font-face \{ font-family: "MJDela"; src: url\(data:font\/woff2;base64,[A-Za-z0-9+/=]{1000,}\)/.test(html)) { console.error('字体が data: で埋め込まれていません'); process.exit(1); }
if (!/Copyright 2020 The Dela Gothic Project Authors/.test(html) || !/SIL OPEN FONT LICENSE Version 1\.1/i.test(html)) { console.error('字体の著作権表示・OFL の全文がありません'); process.exit(1); }
if (!/JMdict/.test(html) || !/CC BY-SA/.test(html)) { console.error('辞書の出典（JMdict, CC BY-SA）がありません'); process.exit(1); }
const scripts =[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
if (scripts.length < 4) { console.error('script の数が少なすぎます: ' + scripts.length); process.exit(1); }
scripts.forEach((s, i) => new vm.Script(s, { filename: 'script' + i }));
console.log('check_html: OK（外部参照なし、script ' + scripts.length + ' 個の構文OK）');
