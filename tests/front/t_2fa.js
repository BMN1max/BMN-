/* Two-step verification + login alerts (frontend): Settings sheet, enable/disable with an emailed code, the blocking sign-in code screen, fail-closed when the
 * security service is unreachable, the pass header only for people who turned it on, and "older server = feature simply unavailable".
 * Playwright Chromium, fixture backend, mock Supabase auth, a FAKE /api/2fa served by this test (no real email, no real server). TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const HOST = 'https://api.2fa.test', RIGHT = '123456';
const INIT = 'window.BMN_R2_API_URL=' + JSON.stringify(HOST) + ';';
function fakeApi(o) {
  const S = Object.assign({ mode: 'ok', available: true, enabled: false, alerts: false, offline: false, calls: [], mediaHeaders: [], alertCalls: 0, mediaStatus: 200 }, o || {});
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  S.handler = async route => {
    const rq = route.request(), url = new URL(rq.url()), path = url.pathname, h = rq.headers();
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (S.offline) return route.abort();
    const json = (status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    S.calls.push(rq.method() + ' ' + path);
    if (path.startsWith('/api/media')) { S.mediaHeaders.push(h['x-bmn-2fa'] || null); return S.mediaStatus === 403 ? json(403, { error: 'Enter your email code to continue.', code: 'two_factor_required' }) : json(200, { ok: true }); }
    if (S.mode === 'old') return json(404, { error: 'Not found' });
    const body = rq.postData() ? JSON.parse(rq.postData()) : {};
    if (path === '/api/2fa/status') return json(200, { available: S.available, enabled: S.enabled, alerts: S.alerts, passed: !S.enabled || h['x-bmn-2fa'] === 'PASS', email: 'a*****e@test.local' });
    if (/\/(enable|disable|login)\/start$/.test(path)) return json(200, { ok: true, challenge: 'chal-' + path.split('/')[3], sentTo: 'a*****e@test.local', expiresInSec: 600 });
    const m = /\/(enable|disable|login)\/(confirm|verify)$/.exec(path);
    if (m) { if (body.code !== RIGHT) return json(400, { error: 'That code is not right. 4 tries left.', code: 'wrong_code' }); if (m[1] === 'enable') S.enabled = true; if (m[1] === 'disable') S.enabled = false; return json(200, { ok: true, pass: 'PASS', enabled: S.enabled }); }
    if (path === '/api/2fa/alerts') { S.alerts = !!body.enabled; return json(200, { ok: true, alerts: S.alerts }); }
    if (path === '/api/2fa/alert') { S.alertCalls++; return json(200, { ok: true, sent: false }); }
    return json(404, {});
  };
  return S;
}
const visible = p => p.evaluate(() => { const r = document.getElementById('bmn2fa'); return !!r && r.dataset.open === '1' && getComputedStyle(r).display !== 'none'; });
const text = p => p.evaluate(() => (document.getElementById('bmn2fa') || { textContent: '' }).textContent.replace(/\s+/g, ' '));
const type = async (p, code) => { await p.fill('#tfCode', code); };
const probeMedia = p => p.evaluate(async h => { try { const r = await fetch(h + '/api/media/presign-video', { method: 'POST', headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }, body: '{}' }); return r.status; } catch (e) { return -1; } }, HOST);
async function session(S, { hint, route = true } = {}) {
  const init = INIT + (hint ? 'try{localStorage.setItem("bmn-2fa-on:' + U.A + '","1")}catch(e){}' : '');
  const u = await newUser(U.A, { settle: 2000, theme: 'dark', scheme: 'dark', device: DEV, init });
  if (route) await u.p.route(HOST + '/**', S.handler);
  return u;
}
async function openSecurity(p) {
  await p.evaluate(() => document.querySelector('[data-act="open-settings"]').click()); await sleep(700);
  await p.evaluate(() => document.querySelector('#lgttSetBody [data-area="privacy"]').click()); await sleep(500);
}
const rowText = p => p.evaluate(() => { const r = [...document.querySelectorAll('#lgttSetBody [data-link]')].find(x => /Two-step/.test(x.textContent)); return r ? r.textContent.replace(/\s+/g, ' ').trim() : null; });
(async () => {
  await seed(); const errs = [];

  /* 1. turn it on from Settings */
  let S = fakeApi(), u = await session(S), p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await p.evaluate(() => window.BMN2FA && window.BMN2FA.check()); await sleep(400);
  check(T + 'a normal account (two-step off) is not blocked by anything', !(await visible(p)));
  check(T + 'no pass header is sent to the API before two-step is turned on (older servers keep working)', await probeMedia(p) === 200 && S.mediaHeaders[S.mediaHeaders.length - 1] === null);
  await openSecurity(p);
  let row = await rowText(p); check(T + 'Settings > Privacy has one real Security row (the two fake switches are gone)', !!row && /Off/.test(row) && !(await p.evaluate(() => /does not secure your login|No alerts are sent/.test(document.getElementById('lgttSetBody').textContent))), String(row));
  await p.evaluate(() => [...document.querySelectorAll('#lgttSetBody [data-link]')].find(x => /Two-step/.test(x.textContent)).click()); await sleep(400);
  check(T + 'the Security sheet opens over the settings', await visible(p) && /Security/.test(await text(p)));
  await p.click('#tfTwo'); await sleep(500);
  check(T + 'turning it on asks for a code that was emailed (masked address shown)', /6-digit code/.test(await text(p)) && /a\*+e@test\.local/.test(await text(p)));
  const rs = await p.evaluate(() => document.getElementById('tfResend').disabled); check(T + 'sending another code is held for 30 seconds', rs === true);
  await type(p, '000000'); await sleep(500);
  check(T + 'a wrong code is refused with a clear message and the field is cleared', /not right/.test(await text(p)) && (await p.inputValue('#tfCode')) === '');
  await type(p, RIGHT); await sleep(700);
  check(T + 'the right code turns two-step on and returns to the Security sheet', S.enabled && /Security/.test(await text(p)) && (await p.getAttribute('#tfTwo', 'aria-checked')) === 'true');
  check(T + 'the on-state and pass are remembered on this device', await p.evaluate(u => localStorage.getItem('bmn-2fa-on:' + u) === '1' && localStorage.getItem('bmn-2fa-pass:' + u) === 'PASS', U.A));
  check(T + 'after turning it on, API calls carry the pass header', await probeMedia(p) === 200 && S.mediaHeaders[S.mediaHeaders.length - 1] === 'PASS');
  await p.click('#tfAlerts'); await sleep(400);
  check(T + 'login alerts can be switched on and are saved on the server', S.alerts && (await p.getAttribute('#tfAlerts', 'aria-checked')) === 'true');
  await p.click('[data-tf="close"]'); await sleep(400);
  check(T + 'closing the sheet shows the new state in the Settings row without reopening Settings', /On/.test(String(await rowText(p))), String(await rowText(p)));

  /* 2. turn it off again */
  await p.evaluate(() => [...document.querySelectorAll('#lgttSetBody [data-link]')].find(x => /Two-step/.test(x.textContent)).click()); await sleep(400);
  await p.click('#tfTwo'); await sleep(500);
  check(T + 'turning it off also needs an emailed code', /6-digit code/.test(await text(p)) && S.enabled);
  await p.click('[data-tf="back"]'); await sleep(300);
  check(T + 'cancelling leaves it on', S.enabled && (await p.getAttribute('#tfTwo', 'aria-checked')) === 'true');
  await p.click('#tfTwo'); await sleep(500); await type(p, RIGHT); await sleep(700);
  check(T + 'the right code turns it off, the pass is forgotten and the header stops', !S.enabled && await p.evaluate(u => !localStorage.getItem('bmn-2fa-pass:' + u) && !localStorage.getItem('bmn-2fa-on:' + u), U.A) && await probeMedia(p) === 200 && S.mediaHeaders[S.mediaHeaders.length - 1] === null);
  await u.ctx.close();

  /* 3. sign-in gate */
  S = fakeApi({ enabled: true, alerts: true }); u = await session(S, { hint: false }); p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await p.evaluate(() => window.BMN2FA.check()); await sleep(700);
  check(T + 'two-step on + no pass: a code screen covers the app', await visible(p) && /Check your email/.test(await text(p)));
  const g = await p.evaluate(() => { const r = document.getElementById('bmn2fa').getBoundingClientRect(), t = document.elementFromPoint(r.width / 2, r.height / 2); return { w: Math.round(r.width), on: !!t && !!t.closest('#bmn2fa'), close: !!document.querySelector('#bmn2fa [data-tf="close"],#bmn2fa [data-tf="back"]') }; });
  check(T + 'the code screen is on top, full width and cannot be dismissed', g.on && g.w >= 300 && !g.close, JSON.stringify(g));
  await p.keyboard.press('Escape'); await sleep(200); check(T + 'Escape does not dismiss it', await visible(p));
  await type(p, '111111'); await sleep(500); check(T + 'a wrong sign-in code keeps the screen and says why', await visible(p) && /not right/.test(await text(p)));
  check(T + 'no login alert is sent before the code is accepted', S.alertCalls === 0);
  await type(p, RIGHT); await sleep(800);
  check(T + 'the right code lets the person in and stores the pass', !(await visible(p)) && await p.evaluate(u => localStorage.getItem('bmn-2fa-pass:' + u) === 'PASS', U.A));
  check(T + 'after sign-in the app asks the server to send the new-device alert (alerts are on)', S.alertCalls === 1, 'alert calls ' + S.alertCalls);
  /* the server later refuses a request (pass revoked): the code screen comes back */
  S.mediaStatus = 403; S.enabled = true; await probeMedia(p); await sleep(900);
  check(T + 'a "two_factor_required" answer from the API brings the code screen back', await visible(p));
  await u.ctx.close();

  /* 4. fail closed + retry */
  S = fakeApi({ enabled: true, offline: true }); u = await session(S, { hint: true }); p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await sleep(1500);
  /* since 492dada a restored session is not re-gated on load (the server still refuses calls without the pass); the gate runs on sign-in or when the app asks again */
  check(T + 'a restored session does not pop the code screen on load (server-side guard still applies)', !(await visible(p)));
  await p.evaluate(() => window.BMN2FA && window.BMN2FA.check()); await sleep(900);
  check(T + 'two-step known to be on and the service unreachable: the app stays locked with a retry', await visible(p) && /reach BMN security/.test(await text(p)));
  S.offline = false; await p.click('[data-tf="retry"]'); await sleep(900);
  check(T + 'retry reaches the service and asks for the code', await visible(p) && /Check your email/.test(await text(p)));
  await u.ctx.close();
  S = fakeApi({ enabled: true, offline: true }); u = await session(S, { hint: false }); p = u.p; await sleep(1500);
  check(T + 'service unreachable and two-step never seen on this device: the app is NOT locked', !(await visible(p)));
  await u.ctx.close();

  /* 5. an older server without the feature */
  S = fakeApi({ mode: 'old' }); u = await session(S); p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await p.evaluate(() => window.BMN2FA.check()); await sleep(500);
  check(T + 'older server (no /api/2fa): no gate, nothing blocked', !(await visible(p)));
  await openSecurity(p); await p.evaluate(() => [...document.querySelectorAll('#lgttSetBody [data-link]')].find(x => /Two-step/.test(x.textContent)).click()); await sleep(600);
  check(T + 'the sheet says it is not switched on yet (and says what is missing) and both switches are disabled', /Not switched on yet/.test(await text(p)) && await p.evaluate(() => document.getElementById('tfTwo').disabled && document.getElementById('tfAlerts').disabled));
  await u.ctx.close();

  check(T + 'no script errors', errs.length === 0, errs.join(' | ')); summary(); process.exit(0);
})();
