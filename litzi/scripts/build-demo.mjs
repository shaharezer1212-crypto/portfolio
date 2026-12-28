// אורז את האפליקציה לקובץ HTML אחד במצב הדגמה, בלי שרת. הרצה: npm run demo
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const pub = new URL('../public/', import.meta.url).pathname;
const { outputFiles } = await build({ entryPoints: [`${pub}js/app.js`], bundle: true, minify: true, format: 'iife', write: false, charset: 'utf8' });
const css = readFileSync(`${pub}app.css`, 'utf8').replace(/url\((fonts\/[^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${readFileSync(pub + f).toString('base64')})`);
const js = outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const art = Object.fromEntries(['pair', 'whole', 'half'].map((n) => [n, `data:image/webp;base64,${readFileSync(`${pub}art/${n}.webp`).toString('base64')}`]));
const prices = JSON.stringify(JSON.parse(readFileSync(`${pub}data/prices.json`, 'utf8'))).replace(/</g, '\\u003c');
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/demo.html', import.meta.url), `<!DOCTYPE html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>ליצ׳י: הדגמה</title>
<meta name="claude:search" content="הדגמה של אפליקציה זוגית לניהול הבית: רשימת קניות משותפת לפי מחלקות, מעקב הוצאות והורדות קבועות, אישור תשלומי אפל פיי, ומשימות עם תזכורות. כרטיסים בוורוד, טורקיז וכתום עם עיטור ליצ׳י. Household app demo for couples: groceries, expenses, chores."><style>${css}</style></head>
<body><div id="app"></div><script>window.LITZI_DEMO = true; window.LITZI_ART = ${JSON.stringify(art)}; window.LITZI_PRICES = ${prices};</script><script>${js}</script></body></html>`);
