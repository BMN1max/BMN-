/* BMN Dock Refract (bmn-dock-refract.js) - EXPERIMENTAL, OFF BY DEFAULT.
   WHAT IT DOES: while the For You feed is open it draws the playing video through the floating dock with a GPU (WebGL) lens
   shader, so the video bends and magnifies across the WHOLE dock (centre, sides, ends and rim; one continuous height field, no
   centre/edge seam), with a faint chromatic split at the rim. It is real per-pixel refraction of the live video, not a blur.
   The engine's own glass (rim light, tint, selection lens, icons) stays on top, unchanged. No extra backplate is added: the
   canvas lives inside #lgttDock under the engine's glass layer and is clipped to the dock's own capsule.
   SWITCH: ?dockrefract=on turns it on (remembered), ?dockrefract=off turns it off, ?dockrefract=debug turns it on and shows a
   small status badge (for phone testing). Default with no switch: OFF = this file registers an API object and does NOTHING else
   (no observer, no listener, no canvas, no WebGL context, no attribute changes).
   WHAT IT NEEDS: a video the browser lets WebGL read. A cross-origin video is only readable if it is loaded with
   crossorigin="anonymous" AND the server answers with Access-Control-Allow-Origin. While the switch is on, this file sets
   crossorigin on the feed videos before they get a src. If the server does not send CORS headers the video would fail to load;
   this file detects that (video error), removes crossorigin, reloads that video once so playback continues, remembers the
   failure for the tab session, and the dock simply keeps the engine glass. Playback is never left broken.
   STOPS COMPLETELY (canvas removed, GL context released, callbacks cancelled) when: switched off, the feed is not the open
   view (Inbox, camera, other tabs), the tab is hidden, the performance governor is above level 0 (html.bmn-fx-1 / bmn-fx-2),
   the user prefers reduced motion or reduced transparency, the engine glass is not mounted, WebGL is unavailable or lost,
   or its own frame cost is too high (self-protection).
   SCHEDULING: no polling timer and no loop of its own. Frames are driven by requestVideoFrameCallback on the active video
   (one callback per presented video frame, capped to ~30 fps); a one-shot rAF only handles a paused video or a layout change.
   Everything else is event driven (stage attributes, html class, perf-level event, visibilitychange, play events, ResizeObserver).
   Reversible: delete the <script> tag. */
(function () {
  'use strict';
  if (window.BMN_DOCKREFRACT) return;
  var root = document.documentElement, KEY = 'bmn-dockrefract', CORS_KEY = 'bmn-dockrefract-cors';
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  var q = /[?&]dockrefract=(on|off|debug)(&|$)/.exec(location.search);
  if (q) { if (q[1] === 'off') lsDel(KEY); else lsSet(KEY, q[1]); }
  var mode = lsGet(KEY);                                       // null (off) | 'on' | 'debug'
  var enabled = mode === 'on' || mode === 'debug';
  var debug = mode === 'debug';

  /* ---------- tunables ---------- */
  var BEND = 0.55;      // rim bend, as a fraction of the dock's half-height (px = BEND * R)
  var MAG = 0.20;       // magnification at the middle of the dock (sampling area shrinks by this fraction)
  var DISP = 0.07;      // chromatic split between R and B (fraction of the distortion)
  var MIN_GAP = 30;     // ms between drawn frames (~33 fps cap)
  var SLOW_GAP = 66;    // ms between frames when the module is running slow (~15 fps)

  var st = {
    on: false, reason: enabled ? 'idle' : 'off', frames: 0, fps: 0, cost: 0, slow: false,
    corsFailed: ssGet(CORS_KEY) === '1', attempts: 0
  };
  var dock = null, cv = null, gl = null, prog = null, tex = null, loc = null, buf = null;
  var vid = null, rvfc = 0, raf = 0, last = 0, fpsT = 0, fpsN = 0, costAcc = 0, costN = 0;
  var tainted = typeof WeakSet === 'function' ? new WeakSet() : null;
  var ro = null, stMO = null, rootMO = null, vidMO = null, stage = null;
  var wired = false, badge = null, badgeTimer = 0, styleEl = null, size = { w: 0, h: 0, dpr: 1 };
  var failed = false;

  /* ---------- guards ---------- */
  function reducedPrefs() {
    try { return matchMedia('(prefers-reduced-motion: reduce)').matches || matchMedia('(prefers-reduced-transparency: reduce)').matches; } catch (e) { return false; }
  }
  function why() {                                              // null = may run; otherwise the reason it may not
    if (!enabled) return 'off';
    if (failed) return 'failed';
    if (st.corsFailed) return 'video server sends no CORS headers';
    if (document.hidden) return 'tab hidden';
    if (reducedPrefs()) return 'reduced motion/transparency';
    if (root.classList.contains('bmn-fx-1') || root.classList.contains('bmn-fx-2')) return 'performance governor';
    if (!root.classList.contains('bmn-glass-on')) return 'engine glass not mounted';
    stage = stage && stage.isConnected ? stage : document.getElementById('lgttStage');
    if (!stage) return 'no stage';
    if (stage.dataset.view !== 'feed' || stage.classList.contains('bmn-inbox-open') || stage.classList.contains('bmn-cam-open')) return 'feed not open';
    dock = dock && dock.isConnected ? dock : document.getElementById('lgttDock');
    if (!dock || !dock.querySelector(':scope > .bmn-gn-host')) return 'dock glass not mounted';
    var av = activeVideo(); if (av && tainted && tainted.has(av)) return 'video not CORS-readable';
    return null;
  }
  function activeVideo() {
    var v = null;
    try { v = window.LGTT && LGTT.audioState ? LGTT.audioState().active : null; } catch (e) {}
    return v && v.tagName === 'VIDEO' && v.classList.contains('lgtt-vid') ? v : null;
  }

  /* ---------- crossorigin handling (only while enabled) ---------- */
  function markVideo(v) {
    if (!enabled || st.corsFailed || !v || v.tagName !== 'VIDEO' || !v.classList.contains('lgtt-vid')) return;
    if (v.getAttribute('crossorigin') == null) { v.setAttribute('crossorigin', 'anonymous'); v.setAttribute('data-bmn-dr-co', '1'); }
  }
  function markAll() { var l = document.querySelectorAll('#lgtt video.lgtt-vid'); for (var i = 0; i < l.length; i++) markVideo(l[i]); }
  function onNodes(muts) {
    for (var i = 0; i < muts.length; i++) {
      var a = muts[i].addedNodes;
      for (var j = 0; j < a.length; j++) {
        var n = a[j]; if (n.nodeType !== 1) continue;
        if (n.tagName === 'VIDEO') markVideo(n);
        else if (n.querySelector) { var l = n.querySelectorAll('video.lgtt-vid'); for (var k = 0; k < l.length; k++) markVideo(l[k]); }
      }
    }
  }
  /* A video that was told crossorigin but whose server sends no CORS headers fails to load. Detect, undo, reload once, keep playing. */
  function onMediaError(e) {
    var v = e.target; if (!v || v.tagName !== 'VIDEO' || v.getAttribute('data-bmn-dr-co') !== '1') return;
    if (!v.getAttribute('src')) return;
    var t = v.currentTime || 0, play = !v.paused;
    /* The feed's own play() handler treats the rejection this failure causes as "autoplay blocked" and marks the slide paused (_paused / is-paused).
       The error event fires BEFORE that rejection, so what _paused holds right now is the viewer's real choice; remember it to undo only that side effect. */
    var sl0 = v.closest && v.closest('.lgtt-slide'), viewerPaused = !!(sl0 && sl0._paused);
    v.removeAttribute('crossorigin'); v.removeAttribute('data-bmn-dr-co');
    var ok = function () {
      v.removeEventListener('loadedmetadata', ok);
      st.corsFailed = true; ssSet(CORS_KEY, '1'); st.reason = 'video server sends no CORS headers';
      try { if (t > 0.05) v.currentTime = t; } catch (x) {}
      /* a play() the feed issued while the load was failing was rejected and left the video paused: resume it if it is the video being watched and the viewer did not pause it */
      var watched = v === activeVideo() && !viewerPaused;
      if (watched && sl0 && sl0._paused) { sl0._paused = false; sl0.classList.remove('is-paused'); }
      if (play || watched) { try { var p = v.play(); if (p && p.catch) p.catch(function () {}); } catch (x) {} }
      unmarkAll(); evaluate();
    };
    v.addEventListener('loadedmetadata', ok);
    try { v.load(); } catch (x) {}
  }
  function unmarkAll() {
    var l = document.querySelectorAll('#lgtt video[data-bmn-dr-co]');
    /* Videos with no src yet get their crossorigin back out (their server has no CORS headers, they would fail to load).
       Videos that already have a src keep it and keep the marker: if one fails, onMediaError repairs it exactly as before. */
    for (var i = 0; i < l.length; i++) if (!l[i].getAttribute('src')) { l[i].removeAttribute('crossorigin'); l[i].removeAttribute('data-bmn-dr-co'); }
  }

  /* ---------- WebGL ---------- */
  var VS = 'attribute vec2 aPos;uniform vec2 uSize;varying vec2 vP;void main(){vP=vec2((aPos.x*.5+.5)*uSize.x,(.5-aPos.y*.5)*uSize.y);gl_Position=vec4(aPos,0.,1.);}';
  var FS = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif',
    'uniform sampler2D uTex;uniform vec2 uSize;uniform vec2 uUV0;uniform vec2 uUVS;',
    'uniform float uBend;uniform float uMag;uniform float uDisp;uniform float uSat;uniform float uGain;uniform float uLift;uniform float uFres;uniform vec2 uSlide;uniform float uShade;',
    'varying vec2 vP;',
    /* One height-field for the whole capsule. d = depth below the rim; n = outward normal. rim: bends the image near the rim and is
       exactly 0 on the centre line, so there is no seam. mag: magnifies everywhere (never 0 in the middle), strongest mid-dock. */
    'vec2 warp(vec2 p,float k,out float t){',
    ' vec2 c=uSize*.5;float R=c.y;vec2 e=p-c;vec2 q=abs(e)-vec2(max(c.x-R,0.),0.);vec2 qq=max(q,0.);float ql=length(qq);',
    ' float d=R-ql;vec2 n=ql>1e-3?sign(e)*qq/ql:vec2(0.,sign(e.y));',
    ' t=clamp(d/R,0.,1.);float rim=(1.-t)*(1.-t);',
    ' vec2 s=p-n*(uBend*R*rim)*k;',
    ' float dome=1.-pow(abs(e.x)/c.x,2.);float mag=uMag*(.35+.65*t)*(.55+.45*dome);',
    ' return c+(s-c)*(1.-mag*k);}',
    /* The glass shows what is really behind it: the video AND the feed's own bottom shade (.lgtt-shade: black .35 -> 0 over the top 22% of the slide,
       0 -> .72 from 48% to the bottom). The shade is evaluated at the refracted sample point, so it bends with the picture. */
    'float shade(vec2 s){float f=(s.y-uSlide.x)/uSlide.y;return uShade*(.72*clamp((f-.48)/.52,0.,1.)+.35*clamp(1.-f/.22,0.,1.));}',
    'vec3 fetch(vec2 s,out float inside){vec2 uv=uUV0+s*uUVS;vec2 f=smoothstep(vec2(0.),vec2(.01),uv)*(1.-smoothstep(vec2(.99),vec2(1.),uv));inside=f.x*f.y;return texture2D(uTex,clamp(uv,0.,1.)).rgb*(1.-shade(s));}',
    'void main(){',
    ' float t,t1,t2,i0,i1,i2;vec2 sg=warp(vP,1.,t);vec2 sr=warp(vP,1.-uDisp,t1);vec2 sb=warp(vP,1.+uDisp,t2);',
    ' vec3 col=vec3(fetch(sr,i0).r,fetch(sg,i1).g,fetch(sb,i2).b);float inside=min(i0,min(i1,i2));',
    ' vec2 c=uSize*.5;float R=c.y;vec2 q=abs(vP-c)-vec2(max(c.x-R,0.),0.);float d=R-length(max(q,0.));',
    ' float l=dot(col,vec3(.299,.587,.114));col=mix(vec3(l),col,uSat)*uGain+uLift;',
    ' col+=vec3(pow(1.-t,3.)*uFres);',
    ' float a=smoothstep(0.,1.2,d)*inside;gl_FragColor=vec4(col*a,a);}'
  ].join('\n');

  function compile(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { var m = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error('shader: ' + m); } return s; }
  function initGL() {
    cv = document.createElement('canvas'); cv.className = 'bmn-dr'; cv.setAttribute('aria-hidden', 'true');
    gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('webgl unavailable');
    var vs = compile(gl.VERTEX_SHADER, VS), fs = compile(gl.FRAGMENT_SHADER, FS);
    prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(prog));
    gl.deleteShader(vs); gl.deleteShader(fs);
    gl.useProgram(prog);
    buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var ap = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 0, 0);
    loc = {}; ['uTex', 'uSize', 'uUV0', 'uUVS', 'uBend', 'uMag', 'uDisp', 'uSat', 'uGain', 'uLift', 'uFres', 'uSlide', 'uShade'].forEach(function (n) { loc[n] = gl.getUniformLocation(prog, n); });
    tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(loc.uTex, 0);
    gl.uniform1f(loc.uBend, BEND); gl.uniform1f(loc.uMag, MAG); gl.uniform1f(loc.uDisp, DISP);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    cv.addEventListener('webglcontextlost', onLost, false);
    ensureStyle();
    dock.insertBefore(cv, dock.firstChild);
    root.classList.add('bmn-dr-on');
    watchDock();
  }
  function onLost(e) { try { e.preventDefault(); } catch (x) {} st.attempts++; if (st.attempts > 2) failed = true; stop('webgl context lost'); }
  function ensureStyle() {
    if (styleEl && styleEl.isConnected) return;
    styleEl = document.createElement('style'); styleEl.id = 'bmn-dock-refract-css';
    /* The engine hides every dock child except its own host (opacity:0!important). This rule out-ranks it for our canvas only. */
    styleEl.textContent =
      'html.bmn-glass-on.bmn-dr-on #lgttDock>canvas.bmn-dr{position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;z-index:0;pointer-events:none;opacity:0!important;transition:opacity .25s}' +
      'html.bmn-glass-on.bmn-dr-on #lgttDock>canvas.bmn-dr.bmn-dr-live{opacity:1!important}' +
      'html.bmn-fx-1 canvas.bmn-dr,html.bmn-fx-2 canvas.bmn-dr{display:none!important}' +
      '#bmnDrBadge{position:fixed;left:8px;top:calc(env(safe-area-inset-top,0px) + 4px);z-index:2147483000;pointer-events:none;font:600 11px/1.3 -apple-system,system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.72);padding:3px 8px;border-radius:9px;max-width:92vw}';
    document.head.appendChild(styleEl);
  }
  function resize() {
    if (!cv || !dock) return;
    var r = dock.getBoundingClientRect(); if (!r.width || !r.height) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2), w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); }
    size.w = r.width; size.h = r.height; size.dpr = dpr;
    gl.uniform2f(loc.uSize, r.width, r.height);
  }
  function watchDock() { if (typeof ResizeObserver === 'function' && dock) { ro = new ResizeObserver(function () { resize(); schedule(); }); ro.observe(dock); } resize(); }

  /* ---------- drawing ---------- */
  function theme() { var t = root.getAttribute('data-bmn-theme'); if (!t) { try { t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch (e) { t = 'dark'; } } return t; }
  var slideCache = null, slideVid = null, shadeOk = false;
  function slideOf(v) { if (slideVid !== v || !slideCache || !slideCache.isConnected) { slideVid = v; slideCache = v.closest('.lgtt-slide'); shadeOk = null; } return slideCache; }
  function shadeKnown(sl) {                                       // only model the shade if it is still the gradient this shader was written for
    if (shadeOk !== null) return shadeOk;
    var el = sl.querySelector('.lgtt-shade'), bg = el ? getComputedStyle(el).backgroundImage : '';
    shadeOk = /0\.72/.test(bg) && /0\.35/.test(bg); return shadeOk;
  }
  function draw() {
    if (!gl || !cv || !vid) return false;
    var v = vid;
    if (v.readyState < 2 || !v.videoWidth || (tainted && tainted.has(v))) { cv.classList.remove('bmn-dr-live'); return false; }
    var d = dock.getBoundingClientRect(), vr = v.getBoundingClientRect();
    if (!d.width || !vr.width || d.bottom < 0 || d.top > innerHeight) return false;
    if (Math.abs(d.width - size.w) > .5 || Math.abs(d.height - size.h) > .5) resize();
    var sc = Math.max(vr.width / v.videoWidth, vr.height / v.videoHeight);             // object-fit: cover
    var dw = v.videoWidth * sc, dh = v.videoHeight * sc, ox = (vr.width - dw) / 2, oy = (vr.height - dh) / 2;
    var t0 = performance.now();
    try { gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v); }
    catch (e) {
      if (tainted) tainted.add(v);
      stop(e && e.name === 'SecurityError' ? 'video not CORS-readable' : 'texture upload failed');   // releases the GL context; resumes on the next readable video
      return false;
    }
    var light = theme() === 'light';
    gl.uniform2f(loc.uUV0, (d.left - vr.left - ox) / dw, (d.top - vr.top - oy) / dh);
    gl.uniform2f(loc.uUVS, 1 / dw, 1 / dh);
    var sl = slideOf(v), sr = sl ? sl.getBoundingClientRect() : null;
    gl.uniform2f(loc.uSlide, sr ? sr.top - d.top : 0, sr && sr.height ? sr.height : 1);
    gl.uniform1f(loc.uShade, sr && shadeKnown(sl) ? 1 : 0);
    gl.uniform1f(loc.uSat, light ? 1.12 : 1.22); gl.uniform1f(loc.uGain, light ? 1.0 : .97); gl.uniform1f(loc.uLift, light ? .04 : 0); gl.uniform1f(loc.uFres, light ? .05 : .09);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    cv.classList.add('bmn-dr-live');
    var c = performance.now() - t0; costAcc += c; costN++;
    st.frames++; fpsN++;
    return true;
  }
  function govern(now) {                                         // self protection: measure our own CPU-side cost
    if (!fpsT) fpsT = now;
    if (now - fpsT >= 1000) { st.fps = Math.round(fpsN * 1000 / (now - fpsT)); fpsN = 0; fpsT = now; }
    if (costN >= 45) {
      st.cost = +(costAcc / costN).toFixed(2); costAcc = 0; costN = 0;
      if (st.cost > 9) { failed = true; st.reason = 'too slow on this device'; stop(st.reason); }
      else if (st.cost > 4.5) st.slow = true;
      else if (st.cost < 2.5) st.slow = false;
    }
  }
  function onFrame(now) {
    rvfc = 0;
    if (!st.on || !vid) return;
    if (now - last >= (st.slow ? SLOW_GAP : MIN_GAP) - 2) { last = now; if (draw()) govern(performance.now()); }
    armVideo();
  }
  function armVideo() {
    if (!st.on || !vid || rvfc || raf) return;
    if (typeof vid.requestVideoFrameCallback === 'function') { if (!vid.paused && !vid.ended) rvfc = vid.requestVideoFrameCallback(onFrame); }
    else if (!vid.paused && !vid.ended) raf = requestAnimationFrame(function (t) { raf = 0; onFrame(t); });
  }
  function schedule() {                                          // one-shot redraw (paused video, layout change, active video change)
    if (!st.on || raf) return;
    raf = requestAnimationFrame(function () { raf = 0; if (!st.on) return; draw(); armVideo(); });
  }

  /* ---------- lifecycle ---------- */
  function bind() {
    var v = activeVideo();
    if (v === vid) return;
    if (vid && rvfc && vid.cancelVideoFrameCallback) { try { vid.cancelVideoFrameCallback(rvfc); } catch (e) {} }
    rvfc = 0; vid = v;
    if (cv) cv.classList.remove('bmn-dr-live');
    if (!vid) { st.reason = 'no active video'; return; }
    if (vid.getAttribute('crossorigin') == null && !st.corsFailed) markVideo(vid);
    st.reason = 'running'; schedule(); armVideo();
  }
  function start() {
    if (st.on) return;
    try { initGL(); } catch (e) { st.attempts++; teardownGL(); st.reason = String(e && e.message || e).slice(0, 60); if (st.attempts > 2 || /unavailable/.test(st.reason)) failed = true; return; }
    st.on = true; last = 0; fpsT = 0; fpsN = 0; costAcc = 0; costN = 0; st.frames = 0; st.reason = 'running';
    bind();
  }
  function teardownGL() {
    if (vid && rvfc && vid.cancelVideoFrameCallback) { try { vid.cancelVideoFrameCallback(rvfc); } catch (e) {} }
    rvfc = 0; if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (ro) { try { ro.disconnect(); } catch (e) {} ro = null; }
    if (gl) {
      try { if (tex) gl.deleteTexture(tex); if (buf) gl.deleteBuffer(buf); if (prog) gl.deleteProgram(prog); var ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); } catch (e) {}
    }
    if (cv) { try { cv.removeEventListener('webglcontextlost', onLost, false); cv.remove(); } catch (e) {} }
    gl = null; cv = null; prog = null; tex = null; buf = null; loc = null; vid = null;
    root.classList.remove('bmn-dr-on');
  }
  function stop(reason) {
    var was = st.on; st.on = false; st.fps = 0;
    teardownGL();
    if (reason) st.reason = reason;
    if (was) renderBadge();
  }
  function evaluate() {
    if (!enabled) return;
    if (!stMO || !vidMO) attach();
    var r = why();
    if (r) { if (st.on) stop(r); else st.reason = r; renderBadge(); return; }
    if (!st.on) start(); else bind();
    renderBadge();
  }

  /* ---------- wiring (only while enabled) ---------- */
  function onPlayish(e) { var t = e.target; if (st.on && t === activeVideo()) { if (t !== vid) bind(); else { schedule(); armVideo(); } } else if (!st.on && t && t.tagName === 'VIDEO') evaluate(); }
  function onSeeked(e) { if (st.on && e.target === vid) schedule(); }
  function onVis() { evaluate(); }
  function onPerf() { evaluate(); }
  function onResizeWin() { if (st.on) { resize(); schedule(); } }
  /* The feed DOM is built by the app after this script runs, so the observers attach as soon as the nodes exist (evaluate() retries). */
  function attach() {
    if (!stMO) { var s = document.getElementById('lgttStage'); if (s) { stMO = new MutationObserver(function () { evaluate(); }); stMO.observe(s, { attributes: true, attributeFilter: ['data-view', 'class'] }); } }
    if (!vidMO) { var l = document.getElementById('lgtt'); if (l) { vidMO = new MutationObserver(onNodes); vidMO.observe(l, { childList: true, subtree: true }); markAll(); } }
  }
  function wire() {
    if (wired) return; wired = true;
    attach();
    rootMO = new MutationObserver(function () { evaluate(); });
    rootMO.observe(root, { attributes: true, attributeFilter: ['class', 'data-bmn-theme'] });
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('playing', onPlayish, true);
    document.addEventListener('pause', onSeeked, true);
    document.addEventListener('seeked', onSeeked, true);
    document.addEventListener('transitionend', onSeeked, true);
    document.addEventListener('error', onMediaError, true);
    window.addEventListener('bmn-perf-level', onPerf);
    window.addEventListener('resize', onResizeWin, { passive: true });
    window.addEventListener('orientationchange', onResizeWin, { passive: true });
    if (debug) { badgeTimer = setInterval(renderBadge, 500); }
    evaluate();
  }
  function unwire() {
    if (!wired) return; wired = false;
    stop('off');
    [stMO, vidMO, rootMO].forEach(function (m) { if (m) try { m.disconnect(); } catch (e) {} }); stMO = vidMO = rootMO = null;
    document.removeEventListener('visibilitychange', onVis);
    document.removeEventListener('playing', onPlayish, true);
    document.removeEventListener('pause', onSeeked, true);
    document.removeEventListener('seeked', onSeeked, true);
    document.removeEventListener('transitionend', onSeeked, true);
    document.removeEventListener('error', onMediaError, true);
    window.removeEventListener('bmn-perf-level', onPerf);
    window.removeEventListener('resize', onResizeWin);
    window.removeEventListener('orientationchange', onResizeWin);
    if (badgeTimer) { clearInterval(badgeTimer); badgeTimer = 0; }
    if (badge) { badge.remove(); badge = null; }
    if (styleEl) { styleEl.remove(); styleEl = null; }
  }

  /* ---------- on-screen status (only with ?dockrefract=debug) ---------- */
  function renderBadge() {
    if (!debug) return;
    if (!badge || !badge.isConnected) { ensureStyleOnly(); badge = document.createElement('div'); badge.id = 'bmnDrBadge'; (document.body || root).appendChild(badge); }
    badge.textContent = 'DockRefract ' + (st.on ? 'ON' : 'idle') + ' | ' + st.reason + (st.on ? ' | ' + st.fps + ' fps | ' + st.cost + ' ms' + (st.slow ? ' (slow)' : '') : '') + (st.corsFailed ? ' | CORS: no' : '');
  }
  function ensureStyleOnly() { if (!styleEl || !styleEl.isConnected) ensureStyle(); }

  function status() {
    return { enabled: enabled, running: st.on, reason: st.reason, frames: st.frames, fps: st.fps, cpuMsPerFrame: st.cost, slow: st.slow, corsFailed: st.corsFailed, failed: failed, debug: debug,
      canvas: !!cv, live: !!(cv && cv.classList.contains('bmn-dr-live')) };
  }
  window.BMN_DOCKREFRACT = {
    version: 1, status: status,
    enable: function (dbg) { enabled = true; debug = !!dbg; failed = false; st.attempts = 0; lsSet(KEY, dbg ? 'debug' : 'on'); wire(); },
    disable: function () { enabled = false; debug = false; lsDel(KEY); unwire(); st.reason = 'off'; },
    /* test hook: draw once now and read back a row of pixels (px = canvas pixels, row from the top) */
    _read: function (row) {
      if (!st.on || !gl) return null; if (!draw()) return null;
      var w = cv.width, h = cv.height, y = Math.max(0, Math.min(h - 1, h - 1 - Math.round(row))), px = new Uint8Array(w * 4);
      gl.readPixels(0, y, w, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return { w: w, h: h, px: Array.prototype.slice.call(px) };
    }
  };
  if (enabled) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire, { once: true }); else wire();
  }
})();
