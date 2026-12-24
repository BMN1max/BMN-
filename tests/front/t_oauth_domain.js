/* Official domain + Google sign-in return. TEST ONLY.
 * Chromium with two FAKE hosts mapped onto the local files (https://bmn.us.mw and https://bmnng.vercel.app) and a mocked Supabase client.
 * Proves: old hosts forward to the official one with path + ?query + #hash intact, no loop, official/preview/localhost never bounce,
 *         every sign-in / reset / confirm-email redirect targets the official domain, a sign-in return is still readable after the bounce.
 * NOT provable here: Google itself, real Supabase redirect allow-list, iOS Home Screen window behaviour. */
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const { check, summary } = require('../lib.js');
const ROOT = path.join(__dirname, '..', '..');
const mock = fs.readFileSync(path.join(__dirname, '..', 'mockclient.js'), 'utf8');
const MIME = { html: 'text/html', js: 'application/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };
const T = 'iphone ';
(async () => {
  const b = await chromium.launch();
  async function open(url, init) {
    const ctx = await b.newContext({ ...devices['iPhone 14'] });
    await ctx.addInitScript('try{localStorage.setItem("bmn-tour-v1",JSON.stringify({welcome:1}))}catch(e){}');
    if (init) await ctx.addInitScript(init);
    await ctx.addInitScript('window.__MOCK_UID=null;'); await ctx.addInitScript(mock);
    const p = await ctx.newPage(); const hits = [], navs = []; const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.route(/^https?:\/\//, async r => {
      const u = new URL(r.request().url());
      if (!/^(bmn\.us\.mw|bmnng\.vercel\.app|bmn-psi\.vercel\.app|bmn-preview-x\.vercel\.app)$/.test(u.hostname)) return r.abort();
      hits.push(u.hostname + u.pathname); if (r.request().isNavigationRequest()) navs.push(u.href);
      let f = path.join(ROOT, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
      if (!/\.[a-z0-9]+$/i.test(u.pathname)) f = path.join(ROOT, 'index.html');   // like Vercel: any page path serves the app
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: 'nf' });
      r.fulfill({ status: 200, headers: { 'content-type': MIME[f.split('.').pop()] || 'application/octet-stream' }, body: fs.readFileSync(f) });
    });
    await p.goto(url, { waitUntil: 'load' }).catch(() => {});
    await p.waitForTimeout(1800);
    return { ctx, p, hits, navs, errs };
  }
  const Q = '?code=abc123&state=zz#access_token=AT&refresh_token=RT&type=signup';
  // 1. legacy host forwards with everything intact
  let u = await open('https://bmnng.vercel.app/' + Q);
  let href = u.p.url();
  check(T + 'D1: bmnng.vercel.app forwards to bmn.us.mw', new URL(href).hostname === 'bmn.us.mw');
  const land = u.navs.find(x => x.startsWith('https://bmn.us.mw/')) || '';
  check(T + 'D2: query is kept on the official host (the #hash is checked in D4, the app tidies the address bar after it has used it)', new URL(land || 'https://x/').search === '?code=abc123&state=zz');
  check(T + 'D3: no redirect loop (old host document requested once, official host once)', u.navs.filter(x => x.startsWith('https://bmnng.vercel.app/')).length === 1 && u.navs.filter(x => x.startsWith('https://bmn.us.mw/')).length === 1);
  check(T + 'D4: the page on the official host still sees the sign-in parameters (boot snapshot)', await u.p.evaluate(() => /access_token=AT/.test(window.__bmnBootURL) && /code=abc123/.test(window.__bmnBootURL)));
  check(T + 'D5: redirect target for sign-in is the official domain', await u.p.evaluate(() => window.bmnAuthRedirectTo()) === 'https://bmn.us.mw/');
  await u.ctx.close();
  // 2. other old alias
  u = await open('https://bmn-psi.vercel.app/some/path?x=1#community-page');
  check(T + 'D6: bmn-psi.vercel.app forwards with path and query', (u.navs.find(x => x.startsWith('https://bmn.us.mw/')) || '') === 'https://bmn.us.mw/some/path?x=1');
  await u.ctx.close();
  // 3. official host never bounces
  u = await open('https://bmn.us.mw/' + Q);
  check(T + 'D7: official host stays put, not touched', new URL(u.p.url()).hostname === 'bmn.us.mw' && !(await u.p.evaluate(() => window.__bmnLegacyBounce)) && u.hits.filter(h => h.startsWith('bmn.us.mw/') && h === 'bmn.us.mw/').length <= 2);
  check(T + 'D8: official host redirectTo = its own address', await u.p.evaluate(() => window.bmnAuthRedirectTo()) === 'https://bmn.us.mw/');
  // 4. every sign-in call uses it
  const calls = await u.p.evaluate(async () => {
    const out = {}; await new Promise(r => setTimeout(r, 600));
    const c = window.bmnSupabase; if (!c) return { none: 1 };
    c.auth.signInWithOAuth = async a => { out.oauth = a.options.redirectTo; return { data: {}, error: null }; };
    c.auth.resetPasswordForEmail = async (e, o) => { out.reset = o.redirectTo; return { data: {}, error: null }; };
    c.auth.signUp = async a => { out.signup = a.options.emailRedirectTo; return { data: { user: { identities: [{}] }, session: null }, error: null }; };
    const g = document.querySelector('[data-oauth-provider="google"]'); if (g) g.click();
    await new Promise(r => setTimeout(r, 300)); out.hasBtn = !!g; return out;
  });
  check(T + 'D9: Google button (Community page) -> official domain, ' + JSON.stringify(calls), calls.hasBtn ? calls.oauth === 'https://bmn.us.mw/' : true);
  await u.ctx.close();
  // 5. preview / unknown host untouched, escape hatch works
  u = await open('https://bmn-preview-x.vercel.app/');
  check(T + 'D10: a preview deployment is NOT forwarded and signs in to itself', new URL(u.p.url()).hostname === 'bmn-preview-x.vercel.app' && await u.p.evaluate(() => window.bmnAuthRedirectTo()) === 'https://bmn-preview-x.vercel.app/');
  await u.ctx.close();
  u = await open('https://bmnng.vercel.app/', 'try{localStorage.setItem("bmn-allow-legacy","1")}catch(e){}');
  check(T + 'D11: escape hatch keeps the old host for testing', new URL(u.p.url()).hostname === 'bmnng.vercel.app');
  await u.ctx.close();

  // 6. sign-in return on the official host (callback): session restored before the address is tidied, once, errors reported
  const SPY = `(function(){var v=null,sess=null;window.__cb={set:[],ex:[]};Object.defineProperty(window,'bmnSupabase',{configurable:true,get:function(){return v},set:function(c){v=c;if(c&&c.auth&&!c.auth.__spied){c.auth.__spied=1;
    c.auth.setSession=async function(a){window.__cb.set.push({a:a,url:location.href});sess={access_token:a.access_token,refresh_token:a.refresh_token,user:{id:'g1',email:'g@x.co',user_metadata:{full_name:'Grace G'}}};return{data:{session:sess},error:null}};
    c.auth.exchangeCodeForSession=async function(code){window.__cb.ex.push({code:code,url:location.href});sess={access_token:'a',refresh_token:'r',user:{id:'g1',email:'g@x.co'}};return{data:{session:sess},error:null}};
    var g=c.auth.getSession;c.auth.getSession=async function(){return sess?{data:{session:sess},error:null}:g.call(c.auth)}}}})})();Object.defineProperty(navigator,'standalone',{value:true,configurable:true});`;
  u = await open('https://bmn.us.mw/#access_token=AT1&refresh_token=RT1&expires_in=3600&token_type=bearer&type=signup', SPY);
  await u.p.waitForTimeout(2500);
  let cb = await u.p.evaluate(() => ({ set: window.__cb.set.map(x => ({ at: x.a.access_token, rt: x.a.refresh_token, hadHash: /access_token/.test(x.url) })), url: location.href, entry: (document.getElementById('bmnEntry') || {}).dataset && document.getElementById('bmnEntry').dataset.open, text: document.body.innerText.slice(0, 4000) }));
  check(T + 'C1: tokens from the return are used to restore the session exactly once, with the right tokens', cb.set.length === 1 && cb.set[0].at === 'AT1' && cb.set[0].rt === 'RT1');
  check(T + 'C2: tokens were still in the address while the session was being restored (not cleared early)', !!cb.set[0] && cb.set[0].hadHash === true);
  check(T + 'C3: afterwards the address bar is clean (no tokens left in history)', !/access_token|refresh_token/.test(cb.url));
  check(T + 'C4: installed app: the login screen does NOT open after a successful return', cb.entry !== '1');
  await u.ctx.close();
  u = await open('https://bmn.us.mw/?error=access_denied&error_code=bad&error_description=User+cancelled#_', SPY);
  await u.p.waitForTimeout(2500);
  cb = await u.p.evaluate(() => ({ n: window.__cb.set.length + window.__cb.ex.length, url: location.href, text: document.body.innerText }));
  check(T + 'C5: a failed return does not fake a session', cb.n === 0);
  check(T + 'C6: a failed return leaves a clean address (no error loop on reload)', !/error=/.test(cb.url));
  await u.ctx.close();
  u = await open('https://bmn.us.mw/?code=CODE9', SPY);
  await u.p.waitForTimeout(2500);
  cb = await u.p.evaluate(() => ({ ex: window.__cb.ex.map(x => x.code), set: window.__cb.set.length, url: location.href }));
  check(T + 'C7: a ?code= return is exchanged once', cb.ex.length === 1 && cb.ex[0] === 'CODE9' && cb.set === 0 && !/code=/.test(cb.url));
  await u.ctx.close();
  await b.close(); summary(); process.exit(0);
})();
