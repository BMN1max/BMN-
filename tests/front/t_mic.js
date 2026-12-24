/* Microphone: the audio-session switch on iPhone is not instant. A fake iOS-like session + microphone that only works once the session
 * is not 'ambient' (and refuses the first ask made right after a switch) must still give the app a stream; a real "denied" must not retry;
 * the words on screen must name the real problem. Chromium emulation only. TEST ONLY. DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone';
const T = DEV + ' ';
const INIT = `(function(){
 var as={type:'ambient',_t:0}; Object.defineProperty(navigator,'audioSession',{configurable:true,value:as});
 var sw=0; Object.defineProperty(as,'type',{configurable:true,get:function(){return this._ty||'ambient'},set:function(v){this._ty=v;this._t=Date.now();sw++}});
 window.__mic={calls:0,mode:'flaky'};
 var md=navigator.mediaDevices||{}; var fake=function(c){var m=window.__mic;m.calls++;
  if(m.mode==='denied')return Promise.reject(Object.assign(new Error('denied'),{name:'NotAllowedError'}));
  if(m.mode==='busy')return Promise.reject(Object.assign(new Error('busy'),{name:'NotReadableError'}));
  if(m.mode==='none')return Promise.reject(Object.assign(new Error('none'),{name:'NotFoundError'}));
  var recent=Date.now()-as._t<250, bad=as.type==='ambient'||(recent&&m.calls<2);
  if(bad)return Promise.reject(Object.assign(new Error('Requested device not found'),{name:'NotFoundError'}));
  var tr={kind:'audio',readyState:'live',stop:function(){this.readyState='ended'},addEventListener:function(){}};
  return Promise.resolve({getTracks:function(){return[tr]},getAudioTracks:function(){return[tr]},getVideoTracks:function(){return[]}});};
 try{Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:fake,enumerateDevices:function(){return Promise.resolve([])}}})}catch(e){md.getUserMedia=fake}
})();`;
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 2500, theme: 'dark', scheme: 'dark', device: DEV, init: INIT }); const p = u.p;
  const ask = m => p.evaluate(async m => { window.__mic.mode = m; window.__mic.calls = 0; try { const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } }); return { ok: true, tracks: s.getTracks().length, calls: window.__mic.calls }; } catch (e) { return { ok: false, name: e.name, calls: window.__mic.calls }; } }, m);
  const hasGuard = await p.evaluate(() => !!(window.BMNMedia && navigator.mediaDevices.__bmnSession));
  check(T + 'the media guard wraps getUserMedia', hasGuard);
  const f = await ask('flaky');
  check(T + 'a microphone that fails right after the iPhone session switch is retried and opens', f.ok && f.tracks === 1 && f.calls >= 2, JSON.stringify(f));
  const d = await ask('denied');
  check(T + 'a real "denied" is passed on at once (asked once, not retried)', !d.ok && d.name === 'NotAllowedError' && d.calls === 1, JSON.stringify(d));
  const b = await ask('busy');
  check(T + 'a busy microphone reports its own error after the retries', !b.ok && b.name === 'NotReadableError' && b.calls >= 2, JSON.stringify(b));
  await u.ctx.close(); summary(); process.exit(0);
})();
