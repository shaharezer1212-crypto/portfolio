// מייצר את האייקונים מ-art/icon.png. דורש Playwright. הרצה: node scripts/icons.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire('/')('playwright');
const dir = new URL('../public/icons/', import.meta.url).pathname;
const src = `data:image/png;base64,${readFileSync(new URL('../art/icon.png', import.meta.url)).toString('base64')}`;
const b = await chromium.launch();
const shot = async (name, size, body, bg) => {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<style>body{margin:0;background:${bg};overflow:hidden}svg{display:block}</style>${body}`);
  await p.waitForTimeout(100);
  await p.screenshot({ path: `${dir}${name}.png`, omitBackground: bg === 'transparent' });
  await p.close();
};
// zoom: כמה הפרי ממלא את האייקון. באנדרואיד השוליים נחתכים, לכן שם הוא קטן יותר.
const fruit = (zoom) => `<img src="${src}" style="position:absolute;width:${zoom * 100}%;left:${50 - zoom * 53.5}%;top:${50 - zoom * 49.5}%">`;
for (const [name, size, zoom] of [['icon-192', 192, 1.2], ['icon-512', 512, 1.2], ['apple-touch-icon', 180, 1.2], ['icon-maskable', 512, 0.98]]) await shot(name, size, fruit(zoom), '#ffb938');
// מסך הפתיחה באייפון: תמונה מדויקת לכל גודל מסך (רוחב, גובה, צפיפות).
const pair = `data:image/webp;base64,${readFileSync(new URL('../public/art/pair.webp', import.meta.url)).toString('base64')}`;
const PHONES = [[440, 956, 3], [430, 932, 3], [428, 926, 3], [420, 912, 3], [414, 896, 3], [414, 896, 2], [402, 874, 3], [393, 852, 3], [390, 844, 3], [375, 812, 3], [375, 667, 2]];
for (const [w, h, d] of PHONES) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: d });
  await p.setContent(`<body style="margin:0;display:grid;place-items:center;height:100vh;background:#fff"><img src="${pair}" width="200">`);
  await p.waitForTimeout(100);
  await p.screenshot({ path: `${dir}start-${w}x${h}@${d}.png` });
  await p.close();
}
// סימן חד־צבעי לשורת ההתראות באנדרואיד
await shot('badge', 96, '<svg width="96" height="96" viewBox="0 0 64 64" fill="#fff"><circle cx="32" cy="41" r="19"/><path d="M33 20C36 8 47 4 60 7 57 18 46 24 33 20ZM30 20C27 11 18 7 6 10 9 19 19 24 30 20Z"/></svg>', 'transparent');
await b.close();
