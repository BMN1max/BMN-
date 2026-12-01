/* Visual capture for the Part 1 refinement (Chromium emulation; screenshots only, no assertions).
   SHOTS=<dir> TAG=<name> PROFILES=iphone,android THEMES=dark,light  node tests/shots_refine.js */
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8124/index.html', SHOTS = process.env.SHOTS || '/tmp/claude-0/s10', TAG = process.env.TAG || 'new';
const PROFILES = (process.env.PROFILES || 'iphone').split(','), THEMES = (process.env.THEMES || 'dark,light').split(',');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const CLIPS = process.env.CLIPS || 'http://127.0.0.1:8125';
const mock = fs.readFileSync(path.join(__dirname, 'mockclient.js'), 'utf8');
const DEV = { iphone: devices['iPhone 14'], android: devices['Pixel 7'] };
fs.mkdirSync(SHOTS, { recursive: true });
(async () => {
  const b = await chromium.launch();
  for (const prof of PROFILES) for (const th of THEMES) {
    const ctx = await b.newContext({ ...DEV[prof], colorScheme: th, deviceScaleFactor: 2 });
    await ctx.addInitScript('window.__MOCK_UID="aaaaaaaa-0000-4000-8000-000000000001";window.BMN_API_BASE_URL="https://bmn-r2-api-2026.onrender.com";try{localStorage.setItem("bmn-theme-mode",' + JSON.stringify(th) + ')}catch(e){}');
    await ctx.addInitScript('try{Object.defineProperty(navigator,"standalone",{get:()=>true})}catch(e){}');
    await ctx.addInitScript(mock);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
    await p.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, r => r.abort());
    await p.goto(BASE, { waitUntil: 'load' }); await p.waitForSelector('#lgttDock', { timeout: 30000 }); await p.waitForTimeout(3000);
    await p.evaluate((c) => { const posts = []; for (let i = 0; i < 4; i++) posts.push({ id: 't' + i, u: 'bmn', cap: 'Test clip ' + i + ' #bmn', music: 'Original sound', dur: 8, src: c + '/clip' + ((i % 4) + 1) + '.mp4?n=' + i }); LGTT.setPosts(posts); }, CLIPS);
    await p.waitForTimeout(2500);
    for (let k = 0; k < 3; k++) { await p.locator('text=/^Not now$/').first().click({ timeout: 1200 }).catch(() => {}); await p.waitForTimeout(600); }
    await p.evaluate(() => { document.querySelectorAll('.lgtt-sheet.is-open [data-act="close-layer"]').forEach(b => b.click()); }); await p.waitForTimeout(900);
    const shot = async (n) => p.screenshot({ path: path.join(SHOTS, `${TAG}_${prof}_${th}_${n}.png`) });
    const want = n => !ONLY.length || ONLY.includes(n);
    if (want('feed')) await shot('feed');
    if (want('dock_lift')) { // finger down on the dock, drag toward Inbox, shoot while held
      const r = await p.evaluate(() => { const e = document.querySelector('#lgttDock .lg-track__item[aria-selected="true"]') || document.querySelector('#lgttDock .lg-track__item'); const t = document.querySelector('#lgttDock .lg-track'); const a = e.getBoundingClientRect(), tr = t.getBoundingClientRect(); return { x: a.x + a.width / 2, y: a.y + a.height / 2, w: a.width, tx: tr.x, tw: tr.width }; });
      await p.mouse.move(r.x, r.y); await p.mouse.down(); await p.mouse.move(r.x + r.w * 1.4, r.y, { steps: 8 }); await p.waitForTimeout(350); await shot('dock_lift'); await p.mouse.up(); await p.waitForTimeout(500); await shot('dock_after');
    }
    if (want('comments')) {
      await p.evaluate(() => document.querySelector('.lgtt-slide.is-active [data-act="comment"]').click()); await p.waitForTimeout(1200);
      await p.evaluate(() => { const i = document.getElementById('lgttCmtInput'); i.value = 'Love this one, the colours are unreal. @bmn what song is this?'; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('lgttCmtForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); await p.waitForTimeout(700);
      await p.evaluate(() => { for (const t of ['First!! This is the best clip on here today', 'Replying so I can find this again later, thank you for posting', 'Can we get a part two?']) { const i = document.getElementById('lgttCmtInput'); i.value = t; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('lgttCmtForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); } }); await p.waitForTimeout(900);
      await shot('comments');
      await p.evaluate(() => document.getElementById('lgttCmtInput').focus()); await p.waitForTimeout(300); await shot('comments_focus');
      await p.evaluate(() => document.querySelector('#lgttComments [data-act="close-layer"]').click()); await p.waitForTimeout(800);
    }
    if (want('share')) { await p.evaluate(() => document.querySelector('.lgtt-slide.is-active [data-act="share"]').click()); await p.waitForTimeout(1200); await shot('share'); await p.evaluate(() => document.querySelector('#lgttShare [data-act="close-layer"]').click()); await p.waitForTimeout(800); }
    if (want('settings')) { await p.evaluate(() => LGTT.openSettings()); await p.waitForTimeout(1000); await shot('settings_account'); await p.evaluate(() => document.querySelector('#lgttSetTabs [data-stab="notif"]').click()); await p.waitForTimeout(800); await shot('settings_alerts'); }
    console.log(prof, th, 'errors:', errs.length ? errs.join(' | ') : 'none');
    await ctx.close();
  }
  await b.close();
})();
