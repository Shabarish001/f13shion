// Browser proof for click-a-part-see-it-everywhere. Server up with CACHE_ONLY=1 npm run dev, then: node src/sketch/partLink.e2e.cjs
const { chromium } = require('playwright');
const OUT = '/home/user/f13shion/docs/proof/part-link';
const BASE = 'http://localhost:5173';
const log = (...a) => console.log(...a);
async function navTo(page, label) { await page.locator('header a', { hasText: label }).first().click(); await page.waitForTimeout(1200); }
// A screen point that hits a group of `part`, on the requested side of the drawing.
async function pointOn(page, part, side) {
  return page.evaluate(({ part, side }) => {
    const host = document.querySelector('.sk-host'); const svg = host.querySelector('svg');
    let x0 = 1e9, x1 = -1e9;
    for (const g of svg.querySelectorAll('g[id^="component-"]')) { const r = g.getBoundingClientRect(); if (r.width) { x0 = Math.min(x0, r.left); x1 = Math.max(x1, r.right); } }
    const c = (x0 + x1) / 2;
    const groups = [...svg.querySelectorAll(`g[data-part="${part}"]`)].filter((g) => g.style.display !== 'none');
    for (const g of groups) {
      const r = g.getBoundingClientRect(); if (!r.width) continue;
      const gc = r.left + r.width / 2;
      if (side === 'viewer-right' && gc < c) continue;
      if (side === 'viewer-left' && gc > c) continue;
      for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) {
        const x = r.left + r.width * i / 12, y = r.top + r.height * j / 12;
        const hit = document.elementFromPoint(x, y)?.closest('g[id^="component-"]');
        if (hit === g) return { x, y };
      }
    }
    return null;
  }, { part, side });
}
const selInSketch = (page) => page.evaluate(() => [...document.querySelectorAll('.sk-host g.sel')].map((g) => g.getAttribute('data-part') + ':' + g.id));
const selInPattern = (page) => page.evaluate(() => document.querySelector('.pe-piece.is-selected')?.getAttribute('aria-label') ?? null);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const results = [];
  for (const [gi, name, clicks] of [
    [0, 'shirt', [['collar', null], ['sleeve', 'viewer-right'], ['cuff', 'viewer-left']]],
    [1, 'dress', [['collar', null], ['bodice', null], ['sleeve', 'viewer-left'], ['skirt', null]]],
    [2, 'trousers', [['waistband', null], ['leg', 'viewer-right'], ['leg', 'viewer-left'], ['pocket', null]]],
  ]) {
    await page.goto(BASE + '/');
    await page.locator('.gl-more summary').click();
    await page.locator('.gl-chips button').nth(gi).click();
    await page.waitForURL('**/sketch', { timeout: 20000 }).catch(() => {});
    await page.waitForSelector('.sk-host g[data-part]', { timeout: 60000 });
    await page.waitForTimeout(2500);
    const parts = await page.evaluate(() => [...new Set([...document.querySelectorAll('.sk-host g[data-part]')].map((g) => g.dataset.part))]);
    log(`\n${name}: parts in drawing: ${parts.join(', ')}`);
    for (const [part, side] of clicks) {
      if (!parts.includes(part)) { log(`  (no ${part} in this drawing)`); continue; }
      if (!page.url().endsWith('/sketch')) await navTo(page, 'Sketch');
      const pt = await pointOn(page, part, side);
      if (!pt) { log(`  could not find a point on ${part}`); continue; }
      await page.mouse.click(pt.x, pt.y);
      await page.waitForTimeout(400);
      const menu = await page.locator('.part-menu').count();
      const sk = await selInSketch(page);
      const tag = `${name}-${part}${side ? '-' + side : ''}`;
      await page.screenshot({ path: `${OUT}/${tag}-1-sketch.png` });
      await page.keyboard.press('Escape');
      await navTo(page, 'Pattern');
      const pe = await selInPattern(page);
      await page.screenshot({ path: `${OUT}/${tag}-2-pattern.png` });
      await navTo(page, 'Studio');
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${OUT}/${tag}-3-studio.png` });
      results.push({ tag, menuOpened: menu > 0, sketchSel: sk, patternSel: pe });
      log(`  click ${part} ${side ?? ''}: menu=${menu > 0} sketch=${sk.join(' ')} pattern="${pe}"`);
      await navTo(page, 'Sketch');
    }
    // Reverse: pick each pattern piece in the pattern editor, look at the sketch.
    await navTo(page, 'Pattern');
    const names = await page.evaluate(() => [...document.querySelectorAll('.pe-piece:not(.is-copy)')].map((g) => g.getAttribute('aria-label')));
    for (const n of names.slice(0, 20)) {
      await page.locator(`.pe-piece:not(.is-copy)[aria-label="${n}"]`).first().focus();
      await page.keyboard.press('Enter');
      await navTo(page, 'Sketch');
      const sk = await selInSketch(page);
      log(`  pattern "${n}" -> sketch ${sk.join(' ') || '(none)'}`);
      if (/sleeve|collar|leg|skirt/i.test(n) && !results.some((r) => r.tag === `${name}-rev`)) { await page.screenshot({ path: `${OUT}/${name}-reverse-${n.replace(/\W+/g, '_')}.png` }); results.push({ tag: `${name}-rev` }); }
      await navTo(page, 'Pattern');
    }
  }
  log('\nerrors:', errors.slice(0, 10));
  await browser.close();
})();
