/* BMN Create Studio.
 * One module, no dependencies. Takes over the Create button (window.bmnOpenCamera / bmnShowCreateComposer / bmnCV20.open) and keeps the
 * original Create editor (index.html, #bmnCV20) as the fallback when this browser cannot run the Studio (no WebGL).
 *
 * What it does, honestly:
 *  - Step 1  pick photos/videos with the browser's own media picker (multi-select, camera capture), review, remove, replace, reorder.
 *  - Step 2  edit: trim, split, speed, rotate, crop/reframe, aspect ratio, filters + intensity, brightness/contrast/saturation/warmth,
 *            text overlays, original-sound on/off + volume, optional audio file from the device, undo/redo, live preview.
 *  - Step 3  publish: caption, description, hashtags (stored in the caption text, which is where BMN already reads them), cover frame or
 *            your own cover image, progress, errors and retry.
 * Every edit is BAKED INTO the file that is uploaded (WebGL renderer + MediaRecorder in this browser). Nothing is stored as "edit metadata".
 * A post holds ONE media file in the current database, so several clips are rendered into one video.
 * Upload and post creation use the existing pipeline: /api/media/presign-video -> Cloudflare R2 (videos), uploadCommunityFile (photos),
 * bmnCreateVideoThumbnail/uploadCommunityFile('thumbnails') and bmnInsertPost (posts table). There is no second backend.
 * Needs a later phase (not faked here): licensed music library, server-side rendering, multi-media posts, audience/privacy, cloud drafts.
 */
(function () {
  'use strict';
  if (window.bmnStudio) return;
  var D = document, W = window;

  /* ------------------------------------------------------------------ utils */
  var uid = (function () { var n = 0; return function (p) { return (p || 'i') + (++n) + Math.random().toString(36).slice(2, 6); }; })();
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fmtT = function (s) { s = Math.max(0, s || 0); return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
  var fmtT1 = function (s) { return (Math.max(0, s || 0)).toFixed(1) + 's'; };
  var fmtS = function (b) { return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var isVid = function (f) { return /^video\//.test(f.type) || /\.(mov|mp4|m4v|webm)$/i.test(f.name || ''); };
  var isImg = function (f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name || ''); };
  var isAud = function (f) { return /^audio\//.test(f.type) || /\.(mp3|m4a|aac|wav|ogg|opus)$/i.test(f.name || ''); };
  var SB = function () { try { return bmnSupabase; } catch (_) { return W.bmnSupabase || null; } };
  var maxBytes = function (f) { try { return bmnMaxUploadBytes(f, 'posts'); } catch (_) { return 200 * 1048576; } };
  var MAX_CLIPS = 12, MAX_TOTAL = 180, IMG_LEN = [2, 3, 5, 8];
  var reducedMotion = function () { return !!(W.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); };

  var P = function (d) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>'; };
  var I = {
    x: P('<path d="M6 6l12 12M18 6 6 18"/>'), back: P('<path d="M15 5l-7 7 7 7"/>'), fwd: P('<path d="M9 5l7 7-7 7"/>'), left: P('<path d="M15 6l-6 6 6 6"/>'), right: P('<path d="M9 6l6 6-6 6"/>'),
    undo: P('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'), redo: P('<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
    check: P('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>', pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
    flip: P('<path d="M12 3v18"/><path d="M8 7 3 17h5z"/><path d="m16 7 5 10h-5z"/>'), snow: P('<path d="M12 2v20M4.9 7l14.2 10M4.9 17 19.1 7"/>'),
    tools: P('<path d="M14.7 6.3a4 4 0 0 0 5 5L11 20a2.1 2.1 0 0 1-3-3z"/><path d="M14.7 6.3 18 3l3 3-3.3 3.3"/>'), plus: P('<path d="M12 5v14M5 12h14"/>'), photo: P('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>'),
    cam: P('<path d="M23 7l-7 5 7 5z"/><rect x="1" y="5" width="15" height="14" rx="3"/>'), snap: P('<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>'),
    live: P('<circle cx="12" cy="12" r="3"/><path d="M7 7a7 7 0 0 0 0 10M17 7a7 7 0 0 1 0 10"/>'),
    trash: P('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'), rot: P('<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/>'), split: P('<path d="M12 3v18"/><path d="M5 8l3 4-3 4M19 8l-3 4 3 4"/>'),
    dup: P('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>'), swap: P('<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>'),
    clip: P('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M8 6v12M16 6v12"/>'), crop: P('<path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14"/>'),
    filt: P('<circle cx="9" cy="9" r="6"/><circle cx="15" cy="9" r="6"/><circle cx="12" cy="15" r="6"/>'), adj: P('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
    text: P('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'), music: P('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
    vol: P('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>'), mute: P('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m22 9-6 6M16 9l6 6"/>'),
    check: P('<path d="M5 12l5 5 9-10"/>'), hash: P('<path d="M5 9h14M5 15h14M10 3 8 21M16 3l-2 18"/>')
  };

  /* ------------------------------------------------------------------ colour model (shared by preview, cover and export) */
  var IDENT = { bri: 1, con: 1, sat: 1, warm: 0, sepia: 0, fade: 0, vig: 0, tint: [0, 0, 0] };
  var FILTERS = [
    { id: 'none', name: 'Original', p: IDENT },
    { id: 'vivid', name: 'Vivid', p: { bri: 1.04, con: 1.14, sat: 1.4, warm: .04, sepia: 0, fade: 0, vig: .08, tint: [0, 0, 0] } },
    { id: 'warm', name: 'Warm', p: { bri: 1.04, con: 1.05, sat: 1.1, warm: .6, sepia: .12, fade: .02, vig: .1, tint: [.02, .005, -.02] } },
    { id: 'cool', name: 'Cool', p: { bri: 1.02, con: 1.08, sat: 1.05, warm: -.6, sepia: 0, fade: 0, vig: .08, tint: [-.02, .0, .03] } },
    { id: 'mono', name: 'Mono', p: { bri: 1.04, con: 1.12, sat: 0, warm: 0, sepia: 0, fade: 0, vig: .1, tint: [0, 0, 0] } },
    { id: 'noir', name: 'Noir', p: { bri: .92, con: 1.45, sat: 0, warm: 0, sepia: 0, fade: 0, vig: .38, tint: [0, 0, 0] } },
    { id: 'fade', name: 'Fade', p: { bri: 1.06, con: .86, sat: .85, warm: .1, sepia: .06, fade: .16, vig: 0, tint: [.01, .01, .02] } },
    { id: 'sunset', name: 'Sunset', p: { bri: 1.03, con: 1.1, sat: 1.25, warm: .8, sepia: .18, fade: .03, vig: .16, tint: [.05, -.005, -.03] } },
    { id: 'mint', name: 'Mint', p: { bri: 1.05, con: 1.02, sat: .95, warm: -.25, sepia: 0, fade: .05, vig: 0, tint: [-.03, .03, .01] } },
    { id: 'film', name: 'Film', p: { bri: 1.0, con: 1.18, sat: .9, warm: .25, sepia: .22, fade: .1, vig: .26, tint: [.02, .0, -.01] } }
  ];
  function lerpP(a, b, k) { var o = {}; for (var key in a) { if (key === 'tint') o.tint = a.tint.map(function (v, i) { return v + (b.tint[i] - v) * k; }); else o[key] = a[key] + (b[key] - a[key]) * k; } return o; }
  /* the colour params that the renderer uses for the whole project */
  function colourParams(g) {
    var f = FILTERS.filter(function (x) { return x.id === g.filter; })[0] || FILTERS[0];
    var p = lerpP(IDENT, f.p, clamp(g.intensity, 0, 1));
    p.bri *= 1 + g.bri * .45; p.con *= 1 + g.con * .6; p.sat *= g.sat < 0 ? 1 + g.sat : 1 + g.sat * .8; p.warm = clamp(p.warm + g.warm, -1.2, 1.2);
    return p;
  }

  /* ------------------------------------------------------------------ geometry: output frame <- source pixels */
  var ASPECTS = [['orig', 'Original', 0], ['9:16', '9:16', 9 / 16], ['4:5', '4:5', 4 / 5], ['1:1', '1:1', 1], ['16:9', '16:9', 16 / 9]];
  function projectAspect(S) {
    var a = S.aspect; if (a !== 'orig') return ASPECTS.filter(function (x) { return x[0] === a; })[0][2];
    var c = S.clips[0], as = c && S.assets[c.a]; if (!as) return 9 / 16;
    var w = as.w || 9, h = as.h || 16; if (c.rot % 2) { var t = w; w = h; h = t; } return clamp(w / h, .4, 2.4);
  }
  function outSize(S, longSide) { var ar = projectAspect(S), w, h; if (ar >= 1) { w = longSide; h = longSide / ar; } else { h = longSide; w = longSide * ar; } return [Math.max(2, Math.round(w / 2) * 2), Math.max(2, Math.round(h / 2) * 2)]; }
  /* uniforms for a clip: source uv = A * u' + B ; u' = centre + (o - .5) * vis / zoom   (o = output uv) */
  function geom(clip, as, outAR) {
    var sw = as.w || 1, sh = as.h || 1, k = clip.rot % 4, rw = k % 2 ? sh : sw, rh = k % 2 ? sw : sh, sar = rw / rh, vx, vy;
    if (clip.fit === 'contain') { if (outAR >= sar) { vy = 1; vx = outAR / sar; } else { vx = 1; vy = sar / outAR; } }
    else { if (outAR >= sar) { vx = 1; vy = sar / outAR; } else { vy = 1; vx = outAR / sar; } }
    var z = clamp(clip.zoom, 1, 4), sx = Math.max(0, (1 - vx / z) / 2), sy = Math.max(0, (1 - vy / z) / 2);
    var cx = .5 + clamp(clip.px, -1, 1) * sx, cy = .5 + clamp(clip.py, -1, 1) * sy;
    var A = [[1, 0, 0, 1], [0, -1, 1, 0], [-1, 0, 0, -1], [0, 1, -1, 0]][k], B = [[0, 0], [0, 1], [1, 1], [1, 0]][k];   /* A column-major [a00,a10,a01,a11] */
    return { vx: vx / z, vy: vy / z, cx: cx, cy: cy, sx: sx, sy: sy, A: A, B: B };
  }

  /* ------------------------------------------------------------------ WebGL renderer (one shader: crop/rotate + colour + text overlay) */
  var VS = 'attribute vec2 p;varying vec2 o;void main(){o=vec2(p.x*.5+.5,1.-(p.y*.5+.5));gl_Position=vec4(p,0.,1.);}';
  var FS = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\nvarying vec2 o;uniform sampler2D uT;uniform sampler2D uO;uniform vec4 uG;uniform mat2 uA;uniform vec2 uB;uniform vec4 uC;uniform vec4 uD;uniform vec3 uTint;uniform float uHasO;'
    + 'uniform vec4 uF;uniform vec4 uK;uniform vec3 uKC;uniform vec3 uKB;uniform vec4 uE;uniform vec2 uPx;'
    + 'void main(){vec2 oo=o;if(uF.x>.5)oo.x=1.-oo.x;if(uF.y>.5)oo.y=1.-oo.y;vec2 u=vec2(uG.z,uG.w)+(oo-.5)*vec2(uG.x,uG.y);vec3 c=vec3(0.);float km=1.;'
    + 'if(u.x>=0.&&u.x<=1.&&u.y>=0.&&u.y<=1.){vec2 s=uA*u+uB;c=texture2D(uT,s).rgb;'
    + 'if(uF.z>0.){vec3 nb=texture2D(uT,s+vec2(uPx.x,0.)).rgb+texture2D(uT,s-vec2(uPx.x,0.)).rgb+texture2D(uT,s+vec2(0.,uPx.y)).rgb+texture2D(uT,s-vec2(0.,uPx.y)).rgb;c+=(c-nb*.25)*uF.z*1.6;}'
    + 'if(uK.x>.5){vec2 ka=vec2(-.169*c.r-.331*c.g+.5*c.b,.5*c.r-.419*c.g-.081*c.b);vec2 kb=vec2(-.169*uKC.r-.331*uKC.g+.5*uKC.b,.5*uKC.r-.419*uKC.g-.081*uKC.b);float dy=dot(c-uKC,vec3(.299,.587,.114))*uK.w;float dk=sqrt(dot(ka-kb,ka-kb)+dy*dy);km=smoothstep(uK.y,uK.y+uK.z,dk);}'
    + 'c*=uC.x;c=(c-.5)*uC.y+.5;float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,uC.z);'
    + 'c.r*=1.+uC.w*.14;c.b*=1.-uC.w*.14;'
    + 'vec3 sp=vec3(dot(c,vec3(.393,.769,.189)),dot(c,vec3(.349,.686,.168)),dot(c,vec3(.272,.534,.131)));c=mix(c,sp,uD.x);'
    + 'c=c*(1.-uD.y)+uD.y*.14;c+=uTint;'
    + 'if(uK.x>.5)c=mix(uKB,c,km);'
    + 'if(uF.w>0.)c+=(fract(sin(dot(o*vec2(437.,311.)+uE.z,vec2(12.9898,78.233)))*43758.5453)-.5)*uF.w*.35;'
    + 'c*=1.-uD.z*smoothstep(.3,.85,distance(o,vec2(.5)));}'
    + 'c*=uE.x;'
    + 'if(uHasO>.5){vec4 t=texture2D(uO,o);c=mix(c,t.rgb,t.a);}'
    + 'gl_FragColor=vec4(clamp(c,0.,1.),1.);}';
  var NOFX = { sharp: 0, vig: 0, grain: 0 };
  function hexRGB(h) { h = String(h || '#000000').replace('#', ''); if (h.length === 3) h = h.replace(/(.)/g, '$1$1'); var n = parseInt(h, 16) || 0; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
  var KEYBGS = ['#101114', '#ffffff', '#ff3b5c', '#ffd34d', '#2fb872', '#2f7bff', '#8a5cff', '#ff8a3d'];
  var KEYPRESETS = { green: { c: [.05, .75, .25], lw: .08 }, blue: { c: [.08, .28, .85], lw: .08 } };
  function Renderer(canvas) {
    var gl = canvas.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    if (!gl) return null;
    function sh(t, src) { var s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
    var pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('shader link failed');
    gl.useProgram(pr);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var U = {}; ['uT', 'uO', 'uG', 'uA', 'uB', 'uC', 'uD', 'uTint', 'uHasO', 'uF', 'uK', 'uKC', 'uKB', 'uE', 'uPx'].forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
    function tex(unit) { var t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; }
    var tSrc = tex(0), tOv = tex(1), lastSrc = null, lastOv = null, lastOvVer = -1, maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;
    gl.uniform1i(U.uT, 0); gl.uniform1i(U.uO, 1);
    var self = {
      canvas: canvas, maxTex: maxTex,
      /* src: video/img/canvas element; clip/as/colour/overlay (canvas or null; ovVer changes when the overlay changed) */
      draw: function (src, clip, as, col, ov, ovVer, fade) {
        var W_ = canvas.width, H_ = canvas.height; gl.viewport(0, 0, W_, H_);
        var g = geom(clip, as, W_ / H_);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tSrc);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        var isVideo = src && src.tagName === 'VIDEO';
        if (isVideo || src !== lastSrc) { try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); } catch (e) { return false; } lastSrc = isVideo ? null : src; }
        if (ov) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tOv); if (ov !== lastOv || ovVer !== lastOvVer) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ov); lastOv = ov; lastOvVer = ovVer; } }
        gl.uniform4f(U.uG, g.vx, g.vy, g.cx, g.cy); gl.uniformMatrix2fv(U.uA, false, new Float32Array(g.A)); gl.uniform2f(U.uB, g.B[0], g.B[1]);
        gl.uniform4f(U.uC, col.bri, col.con, col.sat, col.warm);
        var fx = clip.fx || NOFX, kk = clip.key && clip.key.on ? clip.key : null; gl.uniform4f(U.uD, col.sepia, col.fade, clamp(col.vig + (fx.vig || 0) * .9, 0, 1.2), 0);
        gl.uniform4f(U.uF, clip.flipH ? 1 : 0, clip.flipV ? 1 : 0, fx.sharp || 0, fx.grain || 0);
        gl.uniform4f(U.uK, kk ? 1 : 0, kk ? kk.sim : 0, kk ? Math.max(.005, kk.soft) : .01, kk ? kk.lw : 0);
        var kc = kk ? kk.c : [0, 0, 0], kb = kk ? hexRGB(kk.bg) : [0, 0, 0]; gl.uniform3f(U.uKC, kc[0], kc[1], kc[2]); gl.uniform3f(U.uKB, kb[0], kb[1], kb[2]);
        self._n = ((self._n || 0) + 1) % 97; gl.uniform4f(U.uE, fade == null ? 1 : fade, 0, self._n * .137, 0); gl.uniform2f(U.uPx, 1 / Math.max(1, as.w || 1), 1 / Math.max(1, as.h || 1)); gl.uniform3f(U.uTint, col.tint[0], col.tint[1], col.tint[2]); gl.uniform1f(U.uHasO, ov ? 1 : 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return true;
      },
      resize: function (w, h) { if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; lastOv = null; } },
      lost: function () { return gl.isContextLost && gl.isContextLost(); }
    };
    return self;
  }
  var glProbe = null;
  function hasGL() { if (glProbe !== null) return glProbe; try { var c = D.createElement('canvas'); glProbe = !!(c.getContext('webgl') || null); } catch (_) { glProbe = false; } return glProbe; }

  /* ------------------------------------------------------------------ project state, assets, history */
  var fresh = function () { return { assets: {}, clips: [], sel: null, aspect: 'orig', g: { filter: 'none', intensity: 1, bri: 0, con: 0, sat: 0, warm: 0 }, audio: { orig: true, vol: 1, ext: null, extVol: .8 }, caption: '', desc: '', tags: [], cover: null, ver: 0, draftId: null, posterRef: null, posterOf: null, wantCover: null }; };
  var S = fresh(), undo = [], redo = [], root = null, R = {}, step = 'select', ex = null;
  var snap = function () { return JSON.stringify({ clips: S.clips, sel: S.sel, aspect: S.aspect, g: S.g, audio: { orig: S.audio.orig, vol: S.audio.vol, ext: S.audio.ext, extVol: S.audio.extVol } }); };
  function applySnap(j) { var o = JSON.parse(j); S.clips = o.clips; S.sel = o.sel; S.aspect = o.aspect; S.g = o.g; S.audio.orig = o.audio.orig; S.audio.vol = o.audio.vol; S.audio.ext = o.audio.ext; S.audio.extVol = o.audio.extVol; S.ver++; }
  function commit() { undo.push(snap()); if (undo.length > 60) undo.shift(); redo = []; S.ver++; syncHist(); persistSoon(); }
  function changed() { S.ver++; persistSoon(); }
  function doUndo() { if (!undo.length) return; stopPlay(); redo.push(snap()); applySnap(undo.pop()); afterHist(); }
  function doRedo() { if (!redo.length) return; stopPlay(); undo.push(snap()); applySnap(redo.pop()); afterHist(); }
  function afterHist() { if (!S.clips.length) { go('select'); renderSelect(); return; } if (!curClip()) S.sel = S.clips[0].id; syncHist(); layoutStage(); renderStrip(); renderPanel(); seekTo(clamp(PL.t, 0, totalLen())); persistSoon(); }
  function syncHist() { if (R.undo) { R.undo.disabled = !undo.length; R.redo.disabled = !redo.length; } }
  var curClip = function () { return S.clips.filter(function (c) { return c.id === S.sel; })[0] || null; };
  var curIdx = function () { for (var i = 0; i < S.clips.length; i++) if (S.clips[i].id === S.sel) return i; return -1; };
  var asOf = function (c) { return S.assets[c.a]; };
  var clipLen = function (c) { var a = asOf(c); return a.kind === 'video' ? Math.max(.1, (c.te - c.ts) / c.speed) : c.len; };
  var fadeAt = function (c, t) { var L = clipLen(c), f = 1; if (c.fadeIn > 0) f = Math.min(f, clamp(t / c.fadeIn, 0, 1)); if (c.fadeOut > 0) f = Math.min(f, clamp((L - t) / c.fadeOut, 0, 1)); return f; };
  var totalLen = function () { return S.clips.reduce(function (n, c) { return n + clipLen(c); }, 0); };
  var starts = function () { var o = [], t = 0; S.clips.forEach(function (c) { o.push(t); t += clipLen(c); }); return o; };
  function locate(t) { var st = starts(), i = S.clips.length - 1; for (var k = 0; k < st.length; k++) if (t < st[k] + clipLen(S.clips[k]) - 1e-6) { i = k; break; } return { i: Math.max(0, i), local: clamp(t - (st[i] || 0), 0, clipLen(S.clips[i] || { len: 0, ts: 0, te: 0, speed: 1, a: '' })) }; }
  var newClip = function (a) { var as = S.assets[a]; return { id: uid('c'), a: a, ts: 0, te: as.dur || 0, speed: 1, rot: 0, zoom: 1, px: 0, py: 0, fit: 'cover', len: 3, texts: [], flipH: false, flipV: false, fadeIn: 0, fadeOut: 0, fx: { sharp: 0, vig: 0, grain: 0 }, key: null }; };
  function isPristine() {
    if (S.clips.length !== 1 || S.audio.ext || !S.audio.orig || S.audio.vol !== 1) return false;
    var c = S.clips[0], as = asOf(c), g = S.g;
    if (g.bri || g.con || g.sat || g.warm || (g.filter !== 'none' && g.intensity > 0) || c.texts.length || c.rot % 4 || c.zoom !== 1 || c.px || c.py || S.aspect !== 'orig' || c.flipH || c.flipV || c.fadeIn || c.fadeOut || (c.fx && (c.fx.sharp || c.fx.vig || c.fx.grain)) || (c.key && c.key.on)) return false;
    if (as.kind === 'video') return c.ts <= .05 && c.te >= as.dur - .05 && c.speed === 1;
    return /^image\/(jpeg|png|webp)$/.test(as.file.type);
  }

  /* ------------------------------------------------------------------ assets (a picked photo or video) */
  function thumbOf(src, w, h) { var c = D.createElement('canvas'), s = Math.min(1, 160 / Math.max(w, h)); c.width = Math.max(2, Math.round(w * s)); c.height = Math.max(2, Math.round(h * s)); try { c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .7); } catch (_) { return ''; } }
  function onceEv(el, ok, bad, ms) { return new Promise(function (res, rej) { var t = setTimeout(function () { rej(new Error('timeout')); }, ms || 9000); el.addEventListener(ok, function () { clearTimeout(t); res(); }, { once: true }); el.addEventListener(bad, function () { clearTimeout(t); rej(new Error('error')); }, { once: true }); }); }
  async function makeAsset(file, forceId) {
    var id = forceId || uid('a'), url = URL.createObjectURL(file);
    try {
      if (isVid(file)) {
        var v = D.createElement('video'); v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', ''); v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = url; holder().appendChild(v);   /* inside #bmnStudio so the app's one-media-at-a-time guard leaves it alone */
        await onceEv(v, 'loadedmetadata', 'error', 12000);
        /* Chrome's MediaRecorder writes WebM without a length (duration = Infinity). Seeking far past the end makes it compute the real one. */
        if (v.duration === Infinity) { await new Promise(function (res) { var t = setTimeout(res, 5000); v.ontimeupdate = function () { if (isFinite(v.duration)) { clearTimeout(t); v.ontimeupdate = null; res(); } }; v.currentTime = 1e101; }); try { v.currentTime = 0; } catch (_) { } }
        if (!isFinite(v.duration) || !v.videoWidth) throw new Error('unreadable');
        var a = { id: id, kind: 'video', file: file, url: url, w: v.videoWidth, h: v.videoHeight, dur: v.duration, el: v, thumb: '' };
        try { v.currentTime = Math.min(.3, v.duration / 10); await onceEv(v, 'seeked', 'error', 3000); a.thumb = thumbOf(v, a.w, a.h); } catch (_) { }
        if (v.readyState < 2) { try { await onceEv(v, 'loadeddata', 'error', 2500); } catch (_) { } }
        S.assets[id] = a; return a;
      }
      if (isImg(file)) {
        var im = new Image(); im.decoding = 'async'; im.src = url;
        try { await im.decode(); } catch (e) { await onceEv(im, 'load', 'error', 12000); }
        if (!im.naturalWidth) throw new Error('unreadable');
        var el = im, w = im.naturalWidth, h = im.naturalHeight, cap = 4096;
        if (Math.max(w, h) > cap) { var k = cap / Math.max(w, h), c = D.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); el = c; w = c.width; h = c.height; }
        var a2 = { id: id, kind: 'image', file: file, url: url, w: w, h: h, dur: 0, el: el, thumb: thumbOf(el, w, h) };
        S.assets[id] = a2; return a2;
      }
    } catch (e) { try { URL.revokeObjectURL(url); } catch (_) { } throw e; }
    try { URL.revokeObjectURL(url); } catch (_) { }
    throw new Error('type');
  }
  async function addFiles(list, replaceId) {
    var files = Array.prototype.slice.call(list || []).filter(Boolean); if (!files.length) { note('Nothing was selected.'); return; }
    var added = 0, bad = [];
    setLoading(true);
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (!replaceId && S.clips.length >= MAX_CLIPS) { bad.push('Only ' + MAX_CLIPS + ' clips fit in one post.'); break; }
      if (!isVid(f) && !isImg(f)) { bad.push(f.name + ' is not a photo or video.'); continue; }
      if (!f.size) { bad.push(f.name + ' is empty.'); continue; }
      if (f.size > maxBytes(f)) { bad.push(f.name + ' is ' + fmtS(f.size) + ' (limit ' + Math.round(maxBytes(f) / 1048576) + ' MB).'); continue; }
      try {
        var a = await makeAsset(f);
        if (replaceId) { var c = S.clips.filter(function (x) { return x.id === replaceId; })[0]; if (c) { commit(); c.a = a.id; c.ts = 0; c.te = a.dur || 0; c.speed = 1; c.rot = 0; c.zoom = 1; c.px = c.py = 0; added++; } break; }
        if (!added) commit(); S.clips.push(newClip(a.id)); added++;
        /* camera presets (Slo-mo (older drafts may still carry a Time-lapse preset, which keeps working)): the recording is real time; the speed is applied here as an ordinary, editable clip speed */
        if (f.bmnPreset && a.kind === 'video' && f.bmnPreset.speed > 0) { S.clips[S.clips.length - 1].speed = Number(f.bmnPreset.speed); if (f.bmnPreset.mute && S.clips.length === 1) S.audio.orig = false; }
      } catch (e) { bad.push(f.name + ' could not be opened in this browser' + (e.message === 'timeout' ? ' (it took too long to load).' : '.')); }
    }
    setLoading(false);
    if (added && !curClip()) S.sel = S.clips[0].id;
    if (bad.length) note(bad.slice(0, 2).join(' ') + (bad.length > 2 ? ' (+' + (bad.length - 2) + ' more)' : ''), true);
    changed(); renderSelect(); if (step === 'edit') { renderStrip(); layoutStage(); renderPanel(); seekTo(PL.t); }
  }

  /* ------------------------------------------------------------------ audio graph (preview + export share it) */
  var AC = null, exporting = false, extEl = null;
  function ctxAudio() { if (AC) return AC; var C = W.AudioContext || W.webkitAudioContext; if (!C) return null; try { AC = new C(); } catch (_) { AC = null; } return AC; }
  function wire(el, holder) {
    if (holder.gA || holder.noGraph) return; var c = ctxAudio(); if (!c) { holder.noGraph = true; return; }
    try { var s = c.createMediaElementSource(el); holder.gA = c.createGain(); holder.gR = c.createGain(); holder.gR.gain.value = 0; s.connect(holder.gA); s.connect(holder.gR); holder.gA.connect(c.destination); } catch (_) { holder.noGraph = true; holder.gA = null; }
  }
  function setVol(el, holder, v) { wire(el, holder); if (holder.gA) { holder.gA.gain.value = exporting ? 0 : v; holder.gR.gain.value = exporting ? v : 0; el.muted = false; } else { try { el.volume = clamp(v, 0, 1); } catch (_) { } el.muted = v <= 0; } }
  function extAudio() {
    var e = S.audio.ext; if (!e) { if (extEl) { try { extEl.pause(); } catch (_) { } } return null; }
    var a = S.assets[e.a]; if (!a) return null;
    if (!extEl || extEl.__aid !== a.id) { extEl = new Audio(); extEl.preload = 'auto'; extEl.src = a.url; holder().appendChild(extEl); extEl.__aid = a.id; extEl.__h = {}; }
    return extEl;
  }

  /* ------------------------------------------------------------------ text overlay (drawn on a 2D canvas that the shader composites) */
  var ovCache = {};
  function wrapText(ctx, text, maxW) { var out = []; String(text).split('\n').forEach(function (line) { var words = line.split(/\s+/), cur = ''; words.forEach(function (w) { var t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t; }); out.push(cur); }); return out; }
  function drawTexts(ctx, w, h, texts, boxes) {
    ctx.clearRect(0, 0, w, h);
    texts.forEach(function (t) {
      if (!t.t) return; var px = Math.max(8, t.size * h); ctx.font = '700 ' + px + 'px -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var lines = wrapText(ctx, t.t, w * .86), lh = px * 1.18, bw = 0; lines.forEach(function (l) { bw = Math.max(bw, ctx.measureText(l).width); });
      var cx = t.x * w, cy = t.y * h, bh = lh * lines.length, pad = px * .35;
      if (t.bg) { ctx.fillStyle = 'rgba(0,0,0,.6)'; var rx = cx - bw / 2 - pad, ry = cy - bh / 2 - pad * .6, rw = bw + pad * 2, rh = bh + pad * 1.2, r = Math.min(px * .45, rh / 2); ctx.beginPath(); ctx.moveTo(rx + r, ry); ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, r); ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, r); ctx.arcTo(rx, ry + rh, rx, ry, r); ctx.arcTo(rx, ry, rx + rw, ry, r); ctx.closePath(); ctx.fill(); }
      else { ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = px * .18; ctx.shadowOffsetY = px * .04; }
      ctx.fillStyle = t.color; lines.forEach(function (l, i) { ctx.fillText(l, cx, cy - bh / 2 + lh * (i + .5)); });
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      if (boxes) boxes.push({ id: t.id, x0: (cx - bw / 2 - pad) / w, x1: (cx + bw / 2 + pad) / w, y0: (cy - bh / 2 - pad) / h, y1: (cy + bh / 2 + pad) / h });
    });
  }
  function overlayFor(clip, w, h, boxes) {
    if (!clip.texts.length) return null;
    var key = clip.id + '@' + w + 'x' + h, sig = JSON.stringify(clip.texts), o = ovCache[key];
    if (!o) { var c = D.createElement('canvas'); c.width = w; c.height = h; o = ovCache[key] = { c: c, sig: '', ver: 0 }; }
    if (o.sig !== sig || boxes) { drawTexts(o.c.getContext('2d'), w, h, clip.texts, boxes); if (o.sig !== sig) o.ver++; o.sig = sig; }
    return o;
  }

  /* ------------------------------------------------------------------ preview player */
  var PL = { t: 0, playing: false, raf: 0, cur: null, tok: 0 }, PV = null, boxes = [];
  function drawPreview() {
    if (!PV || !S.clips.length) return; var cl = S.clips[locate(PL.t).i] || S.clips[0], as = asOf(cl); if (!as) return;
    if (as.kind === 'video' && as.el.readyState < 2 && !as.el._bmnWait) { as.el._bmnWait = 1; var rd = function () { as.el._bmnWait = 0; as.el.removeEventListener('loadeddata', rd); as.el.removeEventListener('canplay', rd); drawPreview(); }; as.el.addEventListener('loadeddata', rd); as.el.addEventListener('canplay', rd); }   /* iOS gives no frame until the video has data: redraw the moment it does */
    PV.resize(R.cv.width, R.cv.height);
    var b = []; var ov = overlayFor(cl, R.cv.width, R.cv.height, b); boxes = b;
    PV.draw(as.el, cl, as, colourParams(S.g), ov && ov.c, ov && ov.ver, fadeAt(cl, locate(PL.t).local));
  }
  function seeked(el) { return new Promise(function (res) { var done = false, f = function () { if (!done) { done = true; el.removeEventListener('seeked', f); res(); } }; el.addEventListener('seeked', f); setTimeout(f, 700); }); }
  async function seekTo(t) {
    var tok = ++PL.tok; PL.t = clamp(t, 0, totalLen()); var L = locate(PL.t), c = S.clips[L.i]; if (!c) return; var as = asOf(c);
    if (as.kind === 'video') { var target = c.ts + L.local * c.speed; if (Math.abs(as.el.currentTime - target) > .02) { try { as.el.currentTime = target; } catch (_) { } await seeked(as.el); } }
    if (tok !== PL.tok) return; drawPreview(); updTime();
  }
  function updTime() { if (R.time) R.time.textContent = fmtT1(PL.t) + ' / ' + fmtT1(totalLen()); if (R.scrub && !R.scrub._drag) { R.scrub.max = String(Math.max(.1, totalLen())); R.scrub.value = String(PL.t); } tlSync(); }
  function setPlayIcon() { if (!root) return; $$('[data-act="play"]').forEach(function (b) { b.innerHTML = PL.playing ? I.pause : I.play; b.setAttribute('aria-label', PL.playing ? 'Pause' : 'Play'); if (b.classList.contains('st-playbtn')) b.classList.toggle('hide', PL.playing); }); }
  function startClip(i, local) {
    stopEls(); var c = S.clips[i], as = asOf(c); PL.cur = { i: i, wall: performance.now() - local * 1000, el: null };
    if (as.kind === 'video') {
      var el = as.el; PL.cur.el = el; el.playbackRate = c.speed; setVol(el, as, S.audio.orig ? S.audio.vol : 0);
      try { el.currentTime = c.ts + local * c.speed; } catch (_) { }
      var pr = el.play(); if (pr && pr.catch) pr.catch(function () { el.muted = true; el.play().catch(function () { }); note('Your browser blocked sound for this preview. The video will still be posted with its sound.'); });
    }
  }
  function stopEls() { S.clips.forEach(function (c) { var a = asOf(c); if (a && a.kind === 'video') { try { a.el.pause(); } catch (_) { } } }); }
  function play() {
    if (PL.playing || !S.clips.length) return;
    var c = ctxAudio(); if (c && c.state === 'suspended') c.resume().catch(function () { });
    if (PL.t >= totalLen() - .05) PL.t = 0;
    var L = locate(PL.t); PL.playing = true; ++PL.tok; startClip(L.i, L.local);
    var ea = extAudio(); if (ea) { setVol(ea, ea.__h, S.audio.extVol); try { ea.currentTime = ea.duration ? PL.t % ea.duration : 0; } catch (_) { } ea.play().catch(function () { }); }
    setPlayIcon(); loop();
  }
  function stopPlay() { if (!PL.playing) return; PL.playing = false; cancelAnimationFrame(PL.raf); stopEls(); if (extEl) { try { extEl.pause(); } catch (_) { } } setPlayIcon(); }
  function loop() {
    PL.raf = requestAnimationFrame(function () {
      if (!PL.playing) return; var st = starts(), cur = PL.cur, c = S.clips[cur.i], as = asOf(c), loc, done = false;
      if (as.kind === 'video') { loc = (cur.el.currentTime - c.ts) / c.speed; done = cur.el.currentTime >= c.te - .04 || cur.el.ended; } else { loc = (performance.now() - cur.wall) / 1000; done = loc >= c.len; }
      if (done) { if (cur.i + 1 < S.clips.length) { startClip(cur.i + 1, 0); PL.t = st[cur.i + 1]; } else { PL.t = totalLen(); stopPlay(); drawPreview(); updTime(); PL.t = 0; seekTo(0); return; } }
      else PL.t = st[cur.i] + clamp(loc, 0, clipLen(c));
      drawPreview(); updTime(); loop();
    });
  }

  /* ------------------------------------------------------------------ export: bake every edit into one file */
  function recorderMime() { var T = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']; for (var i = 0; i < T.length; i++) { try { if (MediaRecorder.isTypeSupported(T[i])) return T[i]; } catch (_) { } } return ''; }
  var canRecord = function () { return !!(W.MediaRecorder && HTMLCanvasElement.prototype.captureStream); };
  async function exportVideo(ctl) {
    var size = outSize(S, 1280), cv = D.createElement('canvas'); cv.width = size[0]; cv.height = size[1];
    var rd = Renderer(cv); if (!rd) throw new Error('This browser cannot render video effects.');
    var col = colourParams(S.g), total = totalLen(), stream = cv.captureStream(30), c = ctxAudio(), dest = null, silent = false;
    if (c) { try { if (c.state === 'suspended') await c.resume(); dest = c.createMediaStreamDestination(); dest.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); }); } catch (_) { dest = null; } }
    if (!dest) silent = true;
    exporting = true; stopPlay();
    var used = {}; S.clips.forEach(function (cl) { used[cl.a] = 1; });
    Object.keys(used).forEach(function (id) { var a = S.assets[id]; if (a.kind === 'video') { wire(a.el, a); if (a.gR && dest) a.gR.connect(dest); } });
    var ea = extAudio(); if (ea && dest) { setVol(ea, ea.__h, S.audio.extVol); if (ea.__h.gR) ea.__h.gR.connect(dest); }
    var mime = recorderMime(), chunks = [], rec = new MediaRecorder(stream, Object.assign({ videoBitsPerSecond: 5e6, audioBitsPerSecond: 128e3 }, mime ? { mimeType: mime } : {}));
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    var stopped = new Promise(function (res, rej) { rec.onstop = res; rec.onerror = function () { rej(new Error('Recording failed.')); }; });
    var lost = false;
    try {
      rec.start(500); var doneT = 0;
      if (ea && dest) { try { ea.currentTime = 0; await ea.play(); } catch (_) { note('Your audio file could not start, so it will be missing.', true); } }
      for (var i = 0; i < S.clips.length && !ctl.cancel; i++) {
        var cl = S.clips[i], as = asOf(cl), len = clipLen(cl), ov = overlayFor(cl, cv.width, cv.height);
        if (as.kind === 'video') {
          var el = as.el; el.pause(); try { el.currentTime = cl.ts; } catch (_) { } await seeked(el); await sleep(40);
          el.playbackRate = cl.speed; setVol(el, as, S.audio.orig ? S.audio.vol : 0);
          try { await el.play(); } catch (_) { el.muted = true; silent = true; try { await el.play(); } catch (e2) { throw new Error('This browser would not play the clip while preparing the video.'); } }
          await new Promise(function (res) { (function tick() { if (ctl.cancel) return res(); rd.draw(el, cl, as, col, ov && ov.c, ov && ov.ver, fadeAt(cl, (el.currentTime - cl.ts) / cl.speed)); ctl.prog(clamp((doneT + (el.currentTime - cl.ts) / cl.speed) / total, 0, 1)); if (el.currentTime >= cl.te - .03 || el.ended) return res(); if (rd.lost()) { lost = true; return res(); } requestAnimationFrame(tick); })(); });
          el.pause();
        } else {
          var t0 = performance.now(); await new Promise(function (res) { (function tick() { var e = (performance.now() - t0) / 1000; if (ctl.cancel || e >= len) return res(); rd.draw(as.el, cl, as, col, ov && ov.c, ov && ov.ver, fadeAt(cl, e)); ctl.prog(clamp((doneT + e) / total, 0, 1)); requestAnimationFrame(tick); })(); });
        }
        doneT += len;
      }
      rd.draw(asOf(S.clips[S.clips.length - 1]).el, S.clips[S.clips.length - 1], asOf(S.clips[S.clips.length - 1]), col, null, 0, fadeAt(S.clips[S.clips.length - 1], clipLen(S.clips[S.clips.length - 1])));
      await sleep(120); if (rec.state !== 'inactive') rec.stop(); await stopped;
    } finally {
      exporting = false; if (rec.state !== 'inactive') { try { rec.stop(); } catch (_) { } }
      Object.keys(used).forEach(function (id) { var a = S.assets[id]; if (a.gR) { try { a.gR.disconnect(); a.gR.gain.value = 0; } catch (_) { } } });
      if (extEl) { try { extEl.pause(); if (extEl.__h.gR) extEl.__h.gR.disconnect(); } catch (_) { } }
    }
    if (ctl.cancel) throw new Error('cancelled');
    if (lost) throw new Error('The graphics context was lost while rendering. Please try again.');
    var mt = String(rec.mimeType || mime || 'video/webm').split(';')[0], ext = mt.indexOf('mp4') > -1 ? 'mp4' : 'webm';
    var out = new File(chunks, 'bmn-studio-' + Date.now() + '.' + ext, { type: mt }); if (!out.size) throw new Error('The edited video came out empty.');
    out.silentNote = silent && S.audio.orig; return out;
  }
  /* one frame of the finished post (cover candidates, single-photo export) */
  async function frameAt(t, w, h) {
    var L = locate(t), cl = S.clips[L.i], as = asOf(cl), cv = D.createElement('canvas'); cv.width = w; cv.height = h;
    var rd = Renderer(cv); if (!rd) throw new Error('render');
    if (as.kind === 'video') { var target = cl.ts + L.local * cl.speed; try { as.el.currentTime = target; } catch (_) { } await seeked(as.el); await sleep(60); }
    var ov = overlayFor(cl, w, h); rd.draw(as.el, cl, as, colourParams(S.g), ov && ov.c, ov && ov.ver, fadeAt(cl, L.local));
    return await new Promise(function (r) { cv.toBlob(r, 'image/jpeg', .9); });
  }
  async function exportPhoto() {
    var cl = S.clips[0], as = asOf(cl), a = outSize(S, 4), ar = a[0] / a[1], long = Math.min(2160, Math.max(as.w, as.h)), sz = ar >= 1 ? [long, Math.round(long / ar)] : [Math.round(long * ar), long];
    var blob = await frameAt(0, sz[0] % 2 ? sz[0] + 1 : sz[0], sz[1] % 2 ? sz[1] + 1 : sz[1]); if (!blob) throw new Error('The photo could not be prepared.');
    return new File([blob], 'bmn-photo-' + Date.now() + '.jpg', { type: 'image/jpeg' });
  }

  /* ------------------------------------------------------------------ UI: skeleton */
  var TAB = 'clip', selText = null, busyPub = false, gesture = false, loading = 0, pickAt = 0, vvOn = false;
  var SPEEDS = [.25, .5, 1, 1.5, 2, 4, 8], COLORS = ['#ffffff', '#111111', '#ffd34d', '#ff5a66', '#58aaff', '#6ee7a8'];
  var chip = function (label, attrs, on, icon) { return '<button type="button" class="st-chip" ' + attrs + (on == null ? '' : ' aria-pressed="' + (on ? 'true' : 'false') + '"') + '>' + (icon || '') + label + '</button>'; };
  var $ = function (s, r) { return (r || root).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || root).querySelectorAll(s)); };

  function build() {
    if (root) return;
    root = D.createElement('div'); root.id = 'bmnStudio'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Create studio'); root.dataset.step = 'select';
    root.innerHTML = '<div class="st-bgfx"></div>'
      + '<section class="st-screen st-select" data-has="0" aria-label="Create"><div class="st-top"><button type="button" class="st-ib" data-act="close" aria-label="Close">' + I.x + '</button><h2>Create</h2><span style="width:44px"></span></div>'
      + '<div class="st-sel-body"><div class="st-resume st-glass" data-resume hidden></div>'
      + '<div class="st-lead"><h3>Share something</h3><p>Pick how you want to start.</p></div>'
      + '<div class="st-types"><button type="button" class="st-type st-t-video" data-pick="vid"><span class="ic">' + I.cam + '</span><span class="tx"><b>Video</b><small>From your library</small></span></button>'
      + '<button type="button" class="st-type st-t-photo" data-pick="img"><span class="ic">' + I.photo + '</span><span class="tx"><b>Photo</b><small>From your library</small></span></button></div>'
      + '<button type="button" class="st-row st-glass st-mix" data-pick="lib"><span class="ic">' + I.photo + '</span><span class="tx"><b>Photos &amp; videos together</b><small>Mix up to ' + MAX_CLIPS + ' in one post</small></span>' + I.fwd + '</button>'
      + '<div class="st-sect st-live" hidden><h4>Camera</h4><button type="button" class="st-row st-glass" data-act="livecam"><span class="ic">' + I.cam + '</span><span class="tx"><b>Open camera</b><small>Record a video or take a photo</small></span>' + I.fwd + '</button></div>'
      + '<div class="st-sect st-dr-sect"><h4>Drafts</h4><button type="button" class="st-row st-glass" data-act="drafts"><span class="ic">' + I.clip + '</span><span class="tx"><b>Your drafts</b><small data-drcount>Pick up where you left off</small></span>' + I.fwd + '</button></div>'
      + '<div class="st-sect st-cap"><h4>Use your camera</h4><div class="st-src"><button type="button" class="st-row st-glass" data-pick="rec"><span class="ic">' + I.cam + '</span><span class="tx"><b>Record</b><small>Video</small></span></button>'
      + '<button type="button" class="st-row st-glass" data-pick="snap"><span class="ic">' + I.snap + '</span><span class="tx"><b>Take photo</b><small>Camera</small></span></button></div></div>'
      + '<div class="st-sect st-story"><h4>Story</h4><button type="button" class="st-row st-glass" data-act="story"><span class="ic">' + I.text + '</span><span class="tx"><b>Text story</b><small>A colour note for your story ring. Saved on this device.</small></span>' + I.fwd + '</button></div>'
      + '<div class="st-note" data-selnote role="status" aria-live="polite"></div>'
      + '<div class="st-selhead"><h4>Your selection</h4><span class="st-note" data-count></span></div><div class="st-grid" data-grid></div></div>'
      + '<div class="st-foot"><button type="button" class="st-pill" data-pick="lib" aria-label="Add more">' + I.plus + '<span>Add</span></button><button type="button" class="st-pill st-pri" data-act="toedit" disabled>Edit ' + I.fwd + '</button></div></section>'
      + '<section class="st-screen st-edit" aria-label="Edit"><div class="st-top"><button type="button" class="st-ib" data-act="toselect" aria-label="Back to media">' + I.back + '</button>'
      + '<h2 data-edtitle>Edit</h2><button type="button" class="st-pill st-pri" data-act="topub">Next</button></div>'
      + '<div class="st-ed"><div class="st-main"><div class="st-stagewrap" data-stagewrap><div class="st-stage" data-stage><canvas data-cv aria-label="Preview"></canvas><button type="button" class="st-playbtn" data-act="play" aria-label="Play"></button><div class="st-busy">Opening\u2026</div></div></div>'
      + '<div class="st-xport"><div class="st-time" data-time></div><button type="button" class="st-xplay" data-act="play" aria-label="Play"></button><div class="st-xr"><button type="button" class="st-ib" data-act="undo" aria-label="Undo">' + I.undo + '</button><button type="button" class="st-ib" data-act="redo" aria-label="Redo">' + I.redo + '</button></div></div></div>'
      + '<div class="st-ctl"><div class="st-tl"><div class="st-scrub"><input type="range" data-scrub min="0" max="1" step="0.01" value="0" aria-label="Playhead"></div><div class="st-strip" data-strip></div><i class="st-head" aria-hidden="true"></i></div>'
      + '<div class="st-sheet" data-sheet><div class="st-sh-top"><b data-shtitle></b><button type="button" class="st-ib st-done" data-act="closesheet" aria-label="Done">' + I.check + '</button></div><div class="st-panel" data-panel></div></div>'
      + '<div class="st-tabs" role="tablist" aria-label="Tools" data-tabs></div></div></div></section>'
      + '<section class="st-screen st-drafts" aria-label="Drafts"><div class="st-top"><button type="button" class="st-ib" data-act="dr-back" aria-label="Back">' + I.back + '</button><h2>Drafts</h2><span style="width:44px"></span></div>'
      + '<div class="st-sel-body"><div class="st-note" data-drnote role="status" aria-live="polite"></div><div class="st-dr-list" data-drlist></div></div></section>'
      + '<section class="st-screen st-publish" aria-label="Publish"><div class="st-top"><button type="button" class="st-ib" data-act="toedit2" aria-label="Back to editing">' + I.back + '</button><h2>Publish</h2><button type="button" class="st-pill st-pri" data-act="publish">Publish</button></div>'
      + '<div class="st-pub-body" data-pubbody><div class="st-mini"><img data-pubprev alt=""><div><b data-pubsum></b><div class="st-note" data-pubfmt></div></div></div>'
      + '<div class="st-card st-glass"><h4>Details</h4><input class="st-in" data-cap maxlength="150" placeholder="Write a caption…" aria-label="Caption" enterkeyhint="done"><textarea class="st-ta" data-desc maxlength="2800" placeholder="Optional description" aria-label="Description"></textarea></div>'
      + '<div class="st-card st-glass"><h4>Hashtags</h4><div class="st-tags" data-tags></div><div style="display:flex;gap:8px"><input class="st-in" data-tagin maxlength="30" placeholder="Add a hashtag" aria-label="Add a hashtag" enterkeyhint="done" autocapitalize="none" autocorrect="off"><button type="button" class="st-pill" data-act="addtag" aria-label="Add hashtag">' + I.plus + '</button></div><div class="st-note">Hashtags are saved in your caption, where BMN already finds them for Discover.</div></div>'
      + '<div class="st-card st-glass" data-vx-pub hidden><h4>When to publish</h4><label style="display:flex;gap:10px;align-items:center;justify-content:space-between;margin:6px 0"><span>Schedule for later</span><input class="st-in" type="datetime-local" data-sched aria-label="Publish date and time" style="max-width:210px"></label><label style="display:flex;gap:10px;align-items:center;justify-content:space-between;margin:6px 0"><span>Trial: show to a small audience first<small style="display:block;opacity:.6">About 1 in 10 viewers see it in For You until you remove the trial.</small></span><input type="checkbox" data-trial aria-label="Trial publishing"></label></div>'
      + '<div class="st-card st-glass" data-covercard><h4>Cover</h4><div class="st-covers" data-covers></div><div class="st-note" data-covernote></div></div>'
      + '<div class="st-card st-glass"><h4>Not ready yet?</h4><button type="button" class="st-pill" data-act="savedraft">Save draft</button><div class="st-note">Keeps your clips, edits, caption and cover so you can finish later from Create &rarr; Drafts. Music files are not kept in drafts.</div></div>'
      + '<div class="st-card st-glass st-dr-card"><h4>Not ready yet?</h4><button type="button" class="st-pill" data-act="savedraft">Save draft</button><div class="st-note">Keeps your clips, edits, caption and cover so you can finish later from Create &rarr; Drafts. Music files are not kept in drafts.</div></div>'
      + '<div class="st-prog st-card st-glass"><div class="st-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div><div class="row" style="display:flex;justify-content:space-between;align-items:center;gap:10px"><span class="st-note" data-phase></span><button type="button" class="st-pill" data-act="cancelpub">Cancel</button></div></div>'
      + '<div class="st-note" data-status role="status" aria-live="polite"></div></div></section>'
      + '<div class="st-dlg" data-dlg><div class="st-glass"><div data-dtext style="font-size:15px;line-height:1.4"></div><div class="row"><button type="button" class="st-pill" data-d="no">Cancel</button><button type="button" class="st-pill" data-d="mid" hidden>Save draft</button><button type="button" class="st-pill st-pri" data-d="yes">OK</button></div></div></div>'
      + '<div class="st-media" aria-hidden="true" data-media></div><input type="file" hidden multiple accept="image/*,video/*" data-in="lib"><input type="file" hidden multiple accept="video/*" data-in="vid"><input type="file" hidden multiple accept="image/*" data-in="img"><input type="file" hidden accept="video/*" capture="environment" data-in="rec"><input type="file" hidden accept="image/*" capture="environment" data-in="snap">'
      + '<input type="file" hidden accept="image/*,video/*" data-in="repl"><input type="file" hidden accept="audio/*" data-in="aud"><input type="file" hidden accept="image/*" data-in="cover">';
    D.documentElement.appendChild(root);
    R = { cv: $('[data-cv]'), stage: $('[data-stage]'), stagewrap: $('[data-stagewrap]'), play: $('[data-act="play"]'), time: $('[data-time]'), scrub: $('[data-scrub]'), strip: $('[data-strip]'), panel: $('[data-panel]'), sheet: $('[data-sheet]'), shtitle: $('[data-shtitle]'), edit: $('.st-edit'), tabs: $('[data-tabs]'), undo: $('[data-act="undo"]'), redo: $('[data-act="redo"]'), grid: $('[data-grid]'), edtitle: $('[data-edtitle]') };
    R.tabs.innerHTML = [['clip', 'Edit', I.clip], ['crop', 'Crop', I.crop], ['filters', 'Filters', I.filt], ['adjust', 'Adjust', I.adj], ['text', 'Text', I.text], ['audio', 'Audio', I.music], ['tools', 'Tools', I.tools]].map(function (t) { return '<button type="button" class="st-tab" role="tab" data-tab="' + t[0] + '" aria-selected="' + (t[0] === TAB) + '">' + t[2] + '<span>' + t[1] + '</span></button>'; }).join('');
    root.addEventListener('click', onClick); root.addEventListener('change', onChange, true); root.addEventListener('input', onInput, true);
    root.addEventListener('pointerdown', function (e) { if (e.target.closest('[data-pick]')) pickAt = Date.now(); }, true);
    R.scrub.addEventListener('input', function () { R.scrub._drag = true; stopPlay(); seekTo(Number(R.scrub.value)); syncSel(true); });
    R.scrub.addEventListener('change', function () { R.scrub._drag = false; });
    /* the timeline slides under a fixed centre playhead (like CapCut): dragging it is scrubbing */
    R.strip.addEventListener('scroll', function () {
      if (R.tlSet != null && Math.abs(R.strip.scrollLeft - R.tlSet) < 1.5) return;
      R.tlUser = true; clearTimeout(R.tlT); R.tlT = setTimeout(function () { R.tlUser = false; }, 220);
      stopPlay(); seekTo(xToT(R.strip.scrollLeft)); syncSel(true);
    }, { passive: true });
    $('[data-cap]').addEventListener('input', function () { S.caption = this.value; persistSoon(); }); $('[data-desc]').addEventListener('input', function () { S.desc = this.value; persistSoon(); });
    $('[data-cap]').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } });
    $('[data-tagin]').addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ',' || e.key === ' ') { e.preventDefault(); addTag(); } });
    bindStage();
    R.cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); PV = null; note('The preview paused because the graphics were interrupted.', true); });
    R.cv.addEventListener('webglcontextrestored', function () { try { PV = Renderer(R.cv); drawPreview(); } catch (_) { } });
    if (W.ResizeObserver) new ResizeObserver(function () { if (step === 'edit') layoutStage(); }).observe(R.stagewrap);
    W.addEventListener('resize', function () { if (isOpen() && step === 'edit') layoutStage(); });
    var vv = W.visualViewport; if (vv && !vvOn) { vvOn = true; var fit = function () { if (!isOpen()) return; root.style.height = vv.height + 'px'; root.style.transform = vv.offsetTop ? 'translateY(' + vv.offsetTop + 'px)' : ''; }; vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
  }
  var isOpen = function () { return !!(root && root.classList.contains('open')); };
  function note(m, err) {
    if (!root) { try { W.LGTT && LGTT.toast && LGTT.toast(m, 'info'); } catch (_) { } return; }
    var n = $('[data-selnote]'); if (step === 'select' && n) { n.textContent = m || ''; n.classList.toggle('st-err', !!err); }
    var t = D.createElement('div'); t.className = 'st-toast st-glass' + (err ? ' st-err' : ''); t.textContent = m; root.appendChild(t); setTimeout(function () { t.remove(); }, 4200);
  }
  function askRaw(text, yes, no, mid) { return new Promise(function (res) { var d = $('[data-dlg]'), mb = $('[data-d="mid"]'); $('[data-dtext]').textContent = text; $('[data-d="yes"]').textContent = yes || 'OK'; $('[data-d="no"]').textContent = no || 'Cancel'; mb.hidden = !mid; if (mid) mb.textContent = mid; d.classList.add('open'); var h = function (e) { var b = e.target.closest('[data-d]'); if (!b) return; d.removeEventListener('click', h); d.classList.remove('open'); res(b.dataset.d); }; d.addEventListener('click', h); }); }
  function ask(text, yes, no) { return askRaw(text, yes, no, null).then(function (v) { return v === 'yes'; }); }
  function setLoading(b) { loading = Math.max(0, loading + (b ? 1 : -1)); if (R.stage) R.stage.classList.toggle('loading', loading > 0); var n = $('[data-selnote]'); if (n && b) { n.textContent = 'Opening your media…'; n.classList.remove('st-err'); } else if (n && !loading) n.textContent = ''; }

  /* ------------------------------------------------------------------ steps */
  function go(s) {
    step = s; root.dataset.step = s; if (s !== 'edit') stopPlay();
    if (s === 'select') renderSelect();
    if (s !== 'edit') { try { closeSheet(); } catch (_) { } }
    if (s === 'edit') { closeSheet(); if (!PV) { try { PV = Renderer(R.cv); } catch (e) { PV = null; } } layoutStage(); renderStrip(); renderPanel(); syncHist(); setPlayIcon(); seekTo(PL.t); R.edtitle.textContent = S.clips.length + (S.clips.length === 1 ? ' clip' : ' clips'); requestAnimationFrame(function () { R.tlUser = false; tlSync(); }); }
    if (s === 'publish') renderPublish();
    if (s === 'drafts') renderDrafts();
  }
  function renderSelect() {
    if (!root) return; var n = S.clips.length, starts_ = '';
    R.grid.innerHTML = S.clips.map(function (c, i) {
      var a = asOf(c); return '<div class="st-tile" data-cid="' + c.id + '"><img alt="' + (a.kind === 'video' ? 'Video ' : 'Photo ') + (i + 1) + '" src="' + a.thumb + '"><span class="n">' + (i + 1) + '</span>' + (a.kind === 'video' ? '<span class="d">' + fmtT(a.dur) + '</span>' : '')
        + '<button type="button" class="x" data-act="rm" aria-label="Remove">' + I.x + '</button><div class="acts"><button type="button" data-act="mvl" aria-label="Move earlier"' + (i ? '' : ' disabled') + '>' + I.left + '</button><button type="button" data-act="repl" aria-label="Replace">' + I.swap + '</button><button type="button" data-act="mvr" aria-label="Move later"' + (i < n - 1 ? '' : ' disabled') + '>' + I.right + '</button></div></div>';
    }).join('');
    $('.st-select').dataset.has = n ? '1' : '0'; $('[data-count]').textContent = n ? n + ' selected · ' + fmtT(totalLen()) : '';
    $('[data-act="toedit"]').disabled = !n;
    var rs = $('[data-resume]'); rs.hidden = !(draftInfo && !n);
    if (!rs.hidden) rs.innerHTML = '<b>Continue your unfinished post?</b><span class="st-note">' + draftInfo.n + ' clip' + (draftInfo.n === 1 ? '' : 's') + ', saved on this device.</span><div class="row"><button type="button" class="st-pill st-pri" data-act="resume">Continue</button><button type="button" class="st-pill" data-act="dropdraft">Discard</button></div>';
  }
  function moveClip(id, d) { var i = S.clips.map(function (c) { return c.id; }).indexOf(id), j = i + d; if (i < 0 || j < 0 || j >= S.clips.length) return; commit(); var t = S.clips[i]; S.clips[i] = S.clips[j]; S.clips[j] = t; changed(); renderSelect(); if (step === 'edit') { renderStrip(); updTime(); } }
  function removeClip(id) { var i = S.clips.map(function (c) { return c.id; }).indexOf(id); if (i < 0) return; commit(); S.clips.splice(i, 1); if (S.sel === id) S.sel = (S.clips[Math.min(i, S.clips.length - 1)] || {}).id || null; changed(); PL.t = clamp(PL.t, 0, totalLen()); if (!S.clips.length) { go('select'); return; } if (step === 'edit') { stopPlay(); layoutStage(); renderStrip(); renderPanel(); seekTo(PL.t); } renderSelect(); }

  /* ------------------------------------------------------------------ edit: stage, strip, panels */
  function layoutStage() {
    if (!R.stagewrap || !S.clips.length) return; var aw = R.stagewrap.clientWidth - 24, ah = R.stagewrap.clientHeight - 12; if (aw < 40 || ah < 40) return;
    var ar = projectAspect(S), w = Math.min(aw, ah * ar), h = w / ar; R.stage.style.width = Math.round(w) + 'px'; R.stage.style.height = Math.round(h) + 'px';
    var dpr = Math.min(2, W.devicePixelRatio || 1), sz = outSize(S, Math.min(1080, Math.round(Math.max(w, h) * dpr))); R.cv.width = sz[0]; R.cv.height = sz[1]; drawPreview();
  }
  /* timeline geometry: every clip is PPS px per second (never narrower than a thumbnail); time <-> scroll position is piecewise linear */
  var PPS = 44, TLGAP = 4, MINW = 52;
  function tlPos() { return R.tl || []; }
  function tTox(t) { var pos = tlPos(); if (!pos.length) return 0; var L = locate(t), p = pos[Math.min(L.i, pos.length - 1)]; return p.x + (p.len > 0 ? clamp(L.local / p.len, 0, 1) : 0) * p.w; }
  function xToT(x) {
    var pos = tlPos(), st = starts(); if (!pos.length) return 0;
    for (var i = 0; i < pos.length; i++) { var p = pos[i]; if (x < p.x + p.w + TLGAP / 2 || i === pos.length - 1) return st[i] + clamp((x - p.x) / p.w, 0, 1) * p.len; }
    return totalLen();
  }
  function tlSync() { if (!R.strip || !R.tl || R.tlUser) return; var x = Math.round(tTox(PL.t)); R.tlSet = x; if (Math.abs(R.strip.scrollLeft - x) > .5) R.strip.scrollLeft = x; }
  function renderStrip() {
    var st = starts(), pos = [], x = 0, rule = '', cl = '', tx = '', hasTx = false;
    S.clips.forEach(function (c, i) {
      var a = asOf(c), len = clipLen(c), w = Math.max(MINW, Math.round(len * PPS)), tk = '';
      pos.push({ x: x, w: w, len: len });
      for (var k = 0; k < len - .01; k++) tk += '<i style="left:' + Math.round(k / len * w) + 'px"></i>';
      rule += '<div class="seg" style="width:' + w + 'px">' + tk + '<u>' + fmtT1(st[i]) + '</u></div>';
      cl += '<button type="button" class="st-clip' + (c.id === S.sel ? ' on' : '') + '" data-clip="' + c.id + '" style="width:' + w + 'px" aria-label="Clip ' + (i + 1) + '"><span class="th" style="background-image:url(&quot;' + a.thumb + '&quot;)"></span><span class="dur">' + fmtT1(len) + '</span></button>';
      if (c.texts && c.texts.length) { hasTx = true; tx += '<span class="pl t" style="left:' + x + 'px;width:' + w + 'px">T&nbsp;' + esc(String(c.texts[0].t || 'Text').slice(0, 18)) + '</span>'; }
      x += w + TLGAP;
    });
    var total = Math.max(0, x - TLGAP), ea = S.audio.ext && S.assets[S.audio.ext.a];
    R.tl = pos;
    R.strip.innerHTML = '<div class="st-trk" style="width:' + (total + (S.clips.length < MAX_CLIPS ? 64 : 0)) + 'px"><div class="st-rl">' + rule + '</div><div class="st-cl">' + cl
      + (S.clips.length < MAX_CLIPS ? '<button type="button" class="st-add" data-act="addmore" aria-label="Add photo or video">' + I.plus + '</button>' : '') + '</div>'
      + (hasTx ? '<div class="st-row2">' + tx + '</div>' : '') + (ea ? '<div class="st-row2"><span class="pl a" style="left:0;width:' + Math.max(total, 120) + 'px">♪&nbsp;' + esc(String(ea.file.name).slice(0, 40)) + '</span></div>' : '') + '</div>';
    R.edtitle.textContent = S.clips.length + (S.clips.length === 1 ? ' clip' : ' clips') + ' · ' + fmtT(totalLen());
    R.tlUser = false; tlSync();
  }
  function syncSel(rerender) { var L = locate(PL.t), c = S.clips[L.i]; if (c && c.id !== S.sel) { S.sel = c.id; selText = null; $$('.st-clip', R.strip).forEach(function (b) { b.classList.toggle('on', b.dataset.clip === c.id); }); if (rerender) renderPanel(); } }
  var sheetOn = false, TABNAMES = { clip: 'Edit clip', crop: 'Crop & canvas', filters: 'Filters', adjust: 'Adjust', text: 'Text', audio: 'Audio', tools: 'Tools' };
  function openSheet() { sheetOn = true; if (R.edit) R.edit.classList.add('st-shopen'); if (R.shtitle) R.shtitle.textContent = TABNAMES[TAB] || ''; }
  function closeSheet() { sheetOn = false; if (R.edit) R.edit.classList.remove('st-shopen'); $$('[data-tab]').forEach(function (b) { b.setAttribute('aria-selected', 'false'); }); }
  function setTab(t) { if (sheetOn && t === TAB) { closeSheet(); return; } TAB = t; $$('[data-tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === t)); }); renderPanel(); openSheet(); }
  var slider = function (key, label, min, max, step_, val, fmt) { return '<label class="row"><span>' + label + '</span><b data-v="' + key + '">' + fmt(val) + '</b></label><input type="range" data-r="' + key + '" min="' + min + '" max="' + max + '" step="' + step_ + '" value="' + val + '" aria-label="' + label + '">'; };
  function renderPanel() {
    if (!R.panel) return; var c = curClip(), h = ''; if (!c) { R.panel.innerHTML = ''; return; } var as = asOf(c), vid = as.kind === 'video';
    if (TAB === 'clip') {
      if (vid) {
        h += '<div class="row"><span>Start <b data-v="ts">' + fmtT1(c.ts) + '</b></span><span>End <b data-v="te">' + fmtT1(c.te) + '</b></span><span>Length <b data-v="len">' + fmtT1(clipLen(c)) + '</b></span></div>'
          + '<input type="range" data-r="ts" min="0" max="' + as.dur.toFixed(2) + '" step="0.05" value="' + c.ts + '" aria-label="Trim start"><input type="range" data-r="te" min="0" max="' + as.dur.toFixed(2) + '" step="0.05" value="' + c.te + '" aria-label="Trim end">'
          + '<div class="st-chips" role="group" aria-label="Speed">' + SPEEDS.map(function (s) { return chip(s + '×', 'data-speed="' + s + '"', c.speed === s); }).join('') + '</div>';
      } else h += '<div class="st-chips" role="group" aria-label="Photo length">' + IMG_LEN.map(function (s) { return chip(s + ' s', 'data-len="' + s + '"', c.len === s); }).join('') + '</div>';
      h += '<div class="st-chips">' + (vid ? chip('Split', 'data-act="split"', null, I.split) : '') + chip('Rotate', 'data-act="rotate"', null, I.rot) + chip('Duplicate', 'data-act="dup"', null, I.dup) + chip('Replace', 'data-act="repl"', null, I.swap)
        + chip('Earlier', 'data-act="mvl"', null, I.left) + chip('Later', 'data-act="mvr"', null, I.right) + chip('Delete', 'data-act="rm"', null, I.trash) + '</div>';
    } else if (TAB === 'crop') {
      h += '<div class="st-chips" role="group" aria-label="Aspect ratio">' + ASPECTS.map(function (a) { return chip(a[1], 'data-aspect="' + a[0] + '"', S.aspect === a[0]); }).join('') + '</div>'
        + '<div class="st-chips" role="group" aria-label="Fit">' + chip('Fill frame', 'data-fit="cover"', c.fit !== 'contain') + chip('Fit inside', 'data-fit="contain"', c.fit === 'contain') + '</div>'
        + slider('zoom', 'Zoom', 1, 4, 0.01, c.zoom, function (v) { return Number(v).toFixed(2) + '×'; }) + '<div class="st-note">Drag the picture to reposition it. Pinch to zoom.</div>' + '<div class="st-chips">' + chip('Reset framing', 'data-act="resetframe"') + '</div>';
    } else if (TAB === 'filters') {
      h += '<div class="st-filters" role="group" aria-label="Filters">' + FILTERS.map(function (f) { return '<button type="button" class="st-flt" data-filter="' + f.id + '" aria-pressed="' + (S.g.filter === f.id) + '"><img alt="" data-fthumb="' + f.id + '" width="64" height="80"><span>' + f.name + '</span></button>'; }).join('') + '</div>'
        + slider('inten', 'Intensity', 0, 100, 1, Math.round(S.g.intensity * 100), function (v) { return v + '%'; });
    } else if (TAB === 'adjust') {
      h += slider('bri', 'Brightness', -100, 100, 1, Math.round(S.g.bri * 100), String) + slider('con', 'Contrast', -100, 100, 1, Math.round(S.g.con * 100), String) + slider('sat', 'Saturation', -100, 100, 1, Math.round(S.g.sat * 100), String) + slider('warm', 'Warmth', -100, 100, 1, Math.round(S.g.warm * 100), String)
        + '<div class="st-chips">' + chip('Reset adjustments', 'data-act="resetadj"') + '</div>';
    } else if (TAB === 'text') {
      h += '<div class="st-chips">' + chip('Add text', 'data-act="addtext"', null, I.plus) + c.texts.map(function (t, i) { return chip(esc((t.t || 'Text').slice(0, 14)) || 'Text', 'data-text="' + t.id + '"', selText === t.id); }).join('') + '</div>';
      var t = c.texts.filter(function (x) { return x.id === selText; })[0];
      if (t) h += '<input class="st-in" data-tt value="' + esc(t.t) + '" maxlength="120" placeholder="Type your text" aria-label="Text" enterkeyhint="done">' + slider('tsize', 'Size', 3, 14, 0.5, Math.round(t.size * 1000) / 10, function (v) { return v; })
        + '<div class="st-swatches" role="group" aria-label="Colour">' + COLORS.map(function (col) { return '<button type="button" class="st-sw" data-color="' + col + '" style="background:' + col + '" aria-label="Colour ' + col + '" aria-pressed="' + (t.color === col) + '"></button>'; }).join('') + '</div>'
        + '<div class="st-chips">' + chip('Background', 'data-act="textbg"', !!t.bg) + chip('Delete text', 'data-act="rmtext"', null, I.trash) + '</div><div class="st-note">Drag the text on the picture to move it.</div>';
      else h += '<div class="st-note">' + (c.texts.length ? 'Tap a text to edit it.' : 'Add a title or caption that is drawn onto this clip.') + '</div>';
    } else if (TAB === 'audio') {
      var ext = S.audio.ext, ea = ext && S.assets[ext.a];
      h += '<div class="st-chips">' + chip(S.audio.orig ? 'Original sound on' : 'Original sound off', 'data-act="origsound"', S.audio.orig, S.audio.orig ? I.vol : I.mute) + '</div>'
        + slider('vol', 'Original volume', 0, 100, 1, Math.round(S.audio.vol * 100), function (v) { return v + '%'; })
        + '<div class="st-chips">' + chip(ea ? 'Change audio file' : 'Add audio from your device', 'data-act="addaudio"', null, I.music) + (ea ? chip('Remove audio file', 'data-act="rmaudio"', null, I.trash) : '') + '</div>'
        + (ea ? '<div class="st-note">' + esc(ea.file.name) + '</div>' + slider('evol', 'Audio file volume', 0, 100, 1, Math.round(S.audio.extVol * 100), function (v) { return v + '%'; }) : '<div class="st-note">Audio files from your device only. A music library needs a separate licensing phase.</div>');
    } else if (TAB === 'tools') {
      var fx = c.fx || NOFX, k = c.key, stickers = ['\ud83d\ude02', '\ud83d\udd25', '\u2764\ufe0f', '\ud83d\ude0d', '\ud83d\udc4d', '\u2728', '\ud83c\udf89', '\ud83d\udcaf', '\ud83d\ude0e', '\u2b50'];
      h += '<div class="st-chips" role="group" aria-label="Transform">' + chip('Mirror', 'data-act="flipx"', !!c.flipH, I.flip) + chip('Flip', 'data-act="flipy"', !!c.flipV, I.flip) + (vid ? chip('Freeze frame', 'data-act="freeze"', null, I.snow) : '') + '</div>'
        + '<div class="st-sec">Fade</div>' + slider('fin', 'Fade in', 0, 20, 1, Math.round((c.fadeIn || 0) * 10), function (v) { return (v / 10).toFixed(1) + ' s'; }) + slider('fout', 'Fade out', 0, 20, 1, Math.round((c.fadeOut || 0) * 10), function (v) { return (v / 10).toFixed(1) + ' s'; })
        + '<div class="st-sec">Effects</div>' + slider('fxsharp', 'Sharpen', 0, 100, 1, Math.round((fx.sharp || 0) * 100), String) + slider('fxvig', 'Vignette', 0, 100, 1, Math.round((fx.vig || 0) * 100), String) + slider('fxgrain', 'Film grain', 0, 100, 1, Math.round((fx.grain || 0) * 100), String)
        + '<div class="st-sec">Remove background</div>'
        + '<div class="st-chips" role="group" aria-label="Remove background">' + chip('Off', 'data-key="off"', !(k && k.on)) + chip('Green screen', 'data-key="green"', !!(k && k.on && k.mode === 'green')) + chip('Blue screen', 'data-key="blue"', !!(k && k.on && k.mode === 'blue')) + chip(keyPick ? 'Tap the picture\u2026' : 'Pick a colour', 'data-key="pick"', !!(k && k.on && k.mode === 'pick') || keyPick) + '</div>';
      if (k && k.on) h += slider('ksim', 'Strength', 2, 60, 1, Math.round(k.sim * 100), String) + slider('ksoft', 'Edge softness', 1, 40, 1, Math.round(k.soft * 100), String)
        + '<div class="st-swatches" role="group" aria-label="New background">' + KEYBGS.map(function (col) { return '<button type="button" class="st-sw" data-kbg="' + col + '" style="background:' + col + '" aria-label="Background ' + col + '" aria-pressed="' + (k.bg === col) + '"></button>'; }).join('') + '</div>';
      h += '<div class="st-note">' + (k && k.on ? 'The chosen colour becomes transparent and the swatch is used behind your subject. Works best on plain, evenly lit backgrounds.' : 'Takes out a plain background (green screen, blue screen or any solid colour you tap) and puts a new colour behind your subject. It is a colour key, not AI cut-out.') + '</div>'
        + '<div class="st-sec">Stickers</div><div class="st-chips" role="group" aria-label="Stickers">' + stickers.map(function (e) { return '<button type="button" class="st-chip st-emo" data-act="sticker" data-e="' + e + '" aria-label="Add sticker ' + e + '">' + e + '</button>'; }).join('') + '</div>'
        + '<div class="st-chips">' + chip('Reset tools', 'data-act="resettools"') + '</div>';
    }
    R.panel.innerHTML = h;
    if (TAB === 'filters') buildFilterThumbs();
  }
  var keyPick = false, thumbRd = null;
  function holder() { return root.querySelector('[data-media]'); }
  function buildFilterThumbs() {
    var c = curClip(); if (!c) return; try {
      var cv = thumbRd ? thumbRd.canvas : D.createElement('canvas'); cv.width = 128; cv.height = 160; thumbRd = thumbRd || Renderer(cv); if (!thumbRd) return; var as = asOf(c), tc = { rot: c.rot, zoom: 1, px: 0, py: 0, fit: 'cover', texts: [] };
      $$('[data-fthumb]').forEach(function (img) { var f = FILTERS.filter(function (x) { return x.id === img.dataset.fthumb; })[0]; if (thumbRd.draw(as.el, tc, as, lerpP(IDENT, f.p, 1), null, 0)) img.src = cv.toDataURL('image/jpeg', .7); });
    } catch (_) { }
  }

  /* ------------------------------------------------------------------ edit: events */
  function curText() { var c = curClip(); return c && c.texts.filter(function (t) { return t.id === selText; })[0]; }
  function onClick(e) {
    var b = e.target.closest('[data-pick],[data-act],[data-clip],[data-tab],[data-speed],[data-len],[data-aspect],[data-fit],[data-filter],[data-text],[data-color],[data-cv],[data-tagrm],[data-cvsel],[data-key],[data-kbg]'); if (!b) return; var d = b.dataset, c = curClip();
    if (d.pick) { pickAt = Date.now(); $('[data-in="' + d.pick + '"]').click(); return; }
    if (d.tab) { setTab(d.tab); return; }
    if (d.clip) { stopPlay(); var st = starts(), i = S.clips.map(function (x) { return x.id; }).indexOf(d.clip); S.sel = d.clip; selText = null; renderStrip(); renderPanel(); seekTo(st[i]); return; }
    if (d.cvsel != null) { selectCover(Number(d.cvsel)); return; }
    if (d.tagrm != null) { S.tags.splice(Number(d.tagrm), 1); renderTags(); persistSoon(); return; }
    if (c && d.speed) { commit(); var pt = PL.t - starts()[curIdx()]; c.speed = Number(d.speed); changed(); renderStrip(); renderPanel(); seekTo(starts()[curIdx()] + Math.min(pt, clipLen(c))); return; }
    if (c && d.len) { commit(); c.len = Number(d.len); changed(); renderStrip(); renderPanel(); updTime(); return; }
    if (d.aspect) { commit(); S.aspect = d.aspect; changed(); layoutStage(); renderPanel(); return; }
    if (c && d.fit) { commit(); c.fit = d.fit; changed(); drawPreview(); renderPanel(); return; }
    if (d.filter) { commit(); S.g.filter = d.filter; if (S.g.filter !== 'none' && S.g.intensity === 0) S.g.intensity = 1; changed(); drawPreview(); renderPanel(); return; }
    if (c && d.text) { selText = d.text; renderPanel(); return; }
    if (c && d.key) { keyChoose(c, d.key); return; }
    if (c && d.kbg) { commit(); ensureKey(c).bg = d.kbg; changed(); drawPreview(); renderPanel(); return; }
    if (d.color) { var t = curText(); if (t) { commit(); t.color = d.color; changed(); drawPreview(); renderPanel(); } return; }
    var a = d.act; if (!a) return;
    switch (a) {
      case 'close': closeStudio(); break;
      case 'toedit': if (S.clips.length) { if (!curClip()) S.sel = S.clips[0].id; go('edit'); } break;
      case 'toselect': go('select'); break;
      case 'closesheet': closeSheet(); break;
      case 'topub': go('publish'); break;
      case 'livecam': openCam(); break;
      case 'drafts': go('drafts'); break;
      case 'dr-back': go('select'); break;
      case 'dr-open': openCloudDraft(b.closest('[data-did]').dataset.did); break;
      case 'dr-del': deleteCloudDraft(b.closest('[data-did]').dataset.did); break;
      case 'savedraft': saveCloudDraft().then(function (ok) { if (ok) closeStudio(true).then(function () { note('Draft saved. Find it under Create \u2192 Drafts.'); }); }); break;
      case 'toedit2': if (!busyPub) go('edit'); break;
      case 'undo': doUndo(); break; case 'redo': doRedo(); break;
      case 'play': if (PL.playing) stopPlay(); else play(); break;
      case 'addmore': pickAt = Date.now(); $('[data-in="lib"]').click(); break;
      case 'rm': { var id = (b.closest('[data-cid]') || {}).dataset ? b.closest('[data-cid]').dataset.cid : S.sel; removeClip(id); break; }
      case 'mvl': case 'mvr': { var id2 = b.closest('[data-cid]') ? b.closest('[data-cid]').dataset.cid : S.sel; moveClip(id2, a === 'mvl' ? -1 : 1); break; }
      case 'repl': { R.replaceId = b.closest('[data-cid]') ? b.closest('[data-cid]').dataset.cid : S.sel; pickAt = Date.now(); $('[data-in="repl"]').click(); break; }
      case 'resume': resumeDraft(); break;
      case 'story': closeStudio(false, false).then(function (okS) { if (okS) setTimeout(function () { try { if (W.LGTT && W.LGTT.openStoryComposer) W.LGTT.openStoryComposer(); else if (W.LGTT && W.LGTT.openCreate) W.LGTT.openCreate(); } catch (_) { } }, 260); }); break;
      case 'dropdraft': clearDraft(); draftInfo = null; renderSelect(); break;
      case 'split': splitClip(); break;
      case 'rotate': if (c) { commit(); c.rot = (c.rot + 1) % 4; c.px = c.py = 0; changed(); layoutStage(); drawPreview(); } break;
      case 'dup': if (c) { commit(); var n = JSON.parse(JSON.stringify(c)); n.id = uid('c'); n.texts.forEach(function (t) { t.id = uid('t'); }); S.clips.splice(curIdx() + 1, 0, n); S.sel = n.id; changed(); renderStrip(); renderPanel(); seekTo(starts()[curIdx()]); } break;
      case 'resetframe': if (c) { commit(); c.zoom = 1; c.px = c.py = 0; c.fit = 'cover'; changed(); renderPanel(); drawPreview(); } break;
      case 'resetadj': commit(); S.g.bri = S.g.con = S.g.sat = S.g.warm = 0; changed(); renderPanel(); drawPreview(); break;
      case 'flipx': if (c) { commit(); c.flipH = !c.flipH; changed(); drawPreview(); renderPanel(); } break;
      case 'flipy': if (c) { commit(); c.flipV = !c.flipV; changed(); drawPreview(); renderPanel(); } break;
      case 'freeze': freezeFrame(); break;
      case 'sticker': if (c) { commit(); var t5 = { id: uid('t'), t: b.dataset.e, x: .5, y: .5, size: .16, color: '#ffffff', bg: false }; c.texts.push(t5); selText = t5.id; changed(); drawPreview(); } break;
      case 'resettools': if (c) { commit(); c.flipH = c.flipV = false; c.fadeIn = c.fadeOut = 0; c.fx = { sharp: 0, vig: 0, grain: 0 }; c.key = null; keyPick = false; changed(); drawPreview(); renderPanel(); } break;
      case 'addtext': if (c) { commit(); var t2 = { id: uid('t'), t: 'Your text', x: .5, y: .5, size: .06, color: '#ffffff', bg: false }; c.texts.push(t2); selText = t2.id; changed(); renderPanel(); drawPreview(); var ti = $('[data-tt]'); if (ti) { ti.focus(); ti.select(); } } break;
      case 'rmtext': if (c && selText) { commit(); c.texts = c.texts.filter(function (t3) { return t3.id !== selText; }); selText = null; changed(); renderPanel(); drawPreview(); } break;
      case 'textbg': { var t4 = curText(); if (t4) { commit(); t4.bg = !t4.bg; changed(); drawPreview(); renderPanel(); } break; }
      case 'origsound': commit(); S.audio.orig = !S.audio.orig; changed(); renderPanel(); break;
      case 'addaudio': pickAt = Date.now(); $('[data-in="aud"]').click(); break;
      case 'rmaudio': commit(); S.audio.ext = null; changed(); extAudio(); renderPanel(); break;
      case 'addtag': addTag(); break;
      case 'publish': publish(); break;
      case 'cancelpub': if (ctlPub) ctlPub.cancel = true; if (W.bmnCV20 && W.bmnCV20.abort) W.bmnCV20.abort(); break;
    }
  }
  async function onChange(e) {
    var inp = e.target.closest && e.target.closest('input[data-in]'); if (inp) {
      var files = inp.files ? Array.prototype.slice.call(inp.files) : []; try { inp.value = ''; } catch (_) { } pickAt = 0; var k = inp.dataset.in;
      if (!files.length) { if (k === 'rec' || k === 'snap') note('No ' + (k === 'rec' ? 'video' : 'photo') + ' was captured. On a computer, these buttons open a file chooser instead of the camera.'); return; }
      if (k === 'lib' || k === 'vid' || k === 'img' || k === 'rec' || k === 'snap') { await addFiles(files); if (isOpen() && step === 'select' && S.clips.length) go('edit'); }   /* straight into the editor: no media / text step first */
      else if (k === 'repl') { var rid = R.replaceId; R.replaceId = null; await addFiles(files.slice(0, 1), rid); if (step === 'edit') { stopPlay(); renderStrip(); layoutStage(); renderPanel(); seekTo(PL.t); } }
      else if (k === 'aud') { var f = files[0]; if (!isAud(f)) { note('Choose an audio file (mp3, m4a, wav…).', true); return; } if (f.size > 40 * 1048576) { note('That audio file is larger than 40 MB.', true); return; } var id = uid('a'), url = URL.createObjectURL(f); S.assets[id] = { id: id, kind: 'audio', file: f, url: url, el: null }; commit(); S.audio.ext = { a: id }; extEl = null; changed(); renderPanel(); }
      else if (k === 'cover') { var cf = files[0]; if (!isImg(cf)) return; if (S.cover && S.cover.custom) { try { URL.revokeObjectURL(S.cover.custom.url); } catch (_) { } } S.cover = S.cover || { ver: S.ver, items: [], sel: 0 }; S.cover.custom = { file: cf, url: URL.createObjectURL(cf) }; S.cover.sel = -1; renderCovers(); }
      return;
    }
    if (e.target.matches && e.target.matches('[data-r]')) gesture = false;
  }
  function onInput(e) {
    var t = e.target, c = curClip();
    if (t.matches && t.matches('[data-tt]')) { var tx = curText(); if (tx) { if (!t._g) { commit(); t._g = 1; } tx.t = t.value; changed(); drawPreview(); } return; }
    var key = t.dataset && t.dataset.r; if (!key) return; var v = Number(t.value);
    if (!gesture) { commit(); gesture = true; }
    var lab = $('[data-v="' + key + '"]', R.panel), tx2;
    if (key === 'ts' && c) { c.ts = Math.min(v, c.te - .3); t.value = c.ts; stopPlay(); seekToLocal(0); if (lab) lab.textContent = fmtT1(c.ts); }
    else if (key === 'te' && c) { c.te = Math.max(v, c.ts + .3); t.value = c.te; stopPlay(); seekToLocal(Math.max(0, clipLen(c) - .1)); if (lab) lab.textContent = fmtT1(c.te); }
    else if (key === 'zoom' && c) { c.zoom = v; if (lab) lab.textContent = v.toFixed(2) + '×'; drawPreview(); }
    else if (key === 'inten') { S.g.intensity = v / 100; if (lab) lab.textContent = v + '%'; drawPreview(); }
    else if (key === 'bri' || key === 'con' || key === 'sat' || key === 'warm') { S.g[key] = v / 100; if (lab) lab.textContent = v; drawPreview(); }
    else if (c && (key === 'fin' || key === 'fout')) { c[key === 'fin' ? 'fadeIn' : 'fadeOut'] = v / 10; if (lab) lab.textContent = (v / 10).toFixed(1) + ' s'; drawPreview(); }
    else if (c && (key === 'fxsharp' || key === 'fxvig' || key === 'fxgrain')) { c.fx = c.fx || { sharp: 0, vig: 0, grain: 0 }; c.fx[key.slice(2)] = v / 100; if (lab) lab.textContent = v; drawPreview(); }
    else if (c && (key === 'ksim' || key === 'ksoft')) { var kk = ensureKey(c); kk[key === 'ksim' ? 'sim' : 'soft'] = v / 100; if (lab) lab.textContent = v; drawPreview(); }
    else if (key === 'tsize' && (tx2 = curText())) { tx2.size = v / 100; if (lab) lab.textContent = v; drawPreview(); }
    else if (key === 'vol') { S.audio.vol = v / 100; if (lab) lab.textContent = v + '%'; var ca = c && asOf(c); if (ca && ca.kind === 'video' && PL.playing) setVol(ca.el, ca, S.audio.orig ? S.audio.vol : 0); }
    else if (key === 'evol') { S.audio.extVol = v / 100; if (lab) lab.textContent = v + '%'; if (extEl) setVol(extEl, extEl.__h, S.audio.extVol); }
    if (key === 'ts' || key === 'te') { var len = $('[data-v="len"]', R.panel); if (len) len.textContent = fmtT1(clipLen(c)); renderStrip(); }
    changed();
  }
  /* ------------------------------------------------------------------ Tools tab: background removal (colour key), freeze frame */
  function ensureKey(c) { if (!c.key) c.key = { on: false, mode: 'green', c: KEYPRESETS.green.c.slice(), sim: .2, soft: .14, lw: KEYPRESETS.green.lw, bg: KEYBGS[0] }; return c.key; }
  function keyChoose(c, m) {
    if (m === 'off') { commit(); keyPick = false; if (c.key) c.key.on = false; changed(); drawPreview(); renderPanel(); return; }
    if (m === 'pick') { keyPick = !keyPick; renderPanel(); if (keyPick) note('Tap the colour of the background on the picture.'); return; }
    commit(); keyPick = false; var k = ensureKey(c), pr = KEYPRESETS[m]; k.on = true; k.mode = m; k.c = pr.c.slice(); k.lw = pr.lw; changed(); drawPreview(); renderPanel();
  }
  /* sample the clip's own source pixel under a tap on the preview (not the keyed/graded output) */
  function pickKeyAt(nx, ny) {
    var c = curClip(); if (!c) return; var as = asOf(c), src = as.el; keyPick = false;
    var gm = geom(c, as, projectAspect(S)), ox = c.flipH ? 1 - nx : nx, oy = c.flipV ? 1 - ny : ny, u = [gm.cx + (ox - .5) * gm.vx, gm.cy + (oy - .5) * gm.vy];
    if (u[0] < 0 || u[0] > 1 || u[1] < 0 || u[1] > 1) { note('Tap inside the picture.', true); renderPanel(); return; }
    var A = gm.A, sx = A[0] * u[0] + A[2] * u[1] + gm.B[0], sy = A[1] * u[0] + A[3] * u[1] + gm.B[1], w = as.w || 1, h = as.h || 1;
    try {
      var cv = D.createElement('canvas'); cv.width = cv.height = 1; var x = cv.getContext('2d', { willReadFrequently: true }), px = clamp(Math.round(sx * w - 1), 0, w - 3), py = clamp(Math.round(sy * h - 1), 0, h - 3);
      x.drawImage(src, px, py, 3, 3, 0, 0, 1, 1); var d = x.getImageData(0, 0, 1, 1).data, r = d[0] / 255, g = d[1] / 255, b = d[2] / 255;
      var cb = -.169 * r - .331 * g + .5 * b, cr = .5 * r - .419 * g - .081 * b, neutral = Math.hypot(cb, cr) < .09;
      commit(); var k = ensureKey(c); k.on = true; k.mode = 'pick'; k.c = [r, g, b]; k.lw = neutral ? .9 : .1; if (neutral) { k.sim = Math.max(k.sim, .12); } changed(); drawPreview(); renderPanel();
    } catch (_) { note('That colour could not be read from this picture.', true); renderPanel(); }
  }
  async function freezeFrame() {
    var c = curClip(); if (!c) return; var as = asOf(c); if (as.kind !== 'video') return; stopPlay();
    var L = locate(PL.t), srcT = c.ts + L.local * c.speed, el = as.el;
    try { el.currentTime = srcT; } catch (_) { } await seeked(el); await sleep(40);
    var cv = D.createElement('canvas'), sc = Math.min(1, 1920 / Math.max(as.w, as.h)); cv.width = Math.max(2, Math.round(as.w * sc)); cv.height = Math.max(2, Math.round(as.h * sc));
    try { cv.getContext('2d').drawImage(el, 0, 0, cv.width, cv.height); } catch (_) { note('This frame could not be captured.', true); return; }
    var blob = await new Promise(function (r) { cv.toBlob(r, 'image/jpeg', .92); }); if (!blob) { note('This frame could not be captured.', true); return; }
    var a; try { a = await makeAsset(new File([blob], 'freeze-' + Date.now() + '.jpg', { type: 'image/jpeg' })); } catch (_) { note('The frozen frame could not be added.', true); return; }
    commit(); var fz = newClip(a.id); fz.len = 2; ['rot', 'zoom', 'px', 'py', 'fit', 'flipH', 'flipV'].forEach(function (f) { fz[f] = c[f]; }); fz.fx = JSON.parse(JSON.stringify(c.fx || NOFX)); fz.key = c.key ? JSON.parse(JSON.stringify(c.key)) : null;
    var i = curIdx(), pre = srcT - c.ts, post = c.te - srcT, at;
    if (pre < .3) at = i; else if (post < .3) at = i + 1;
    else { var b = JSON.parse(JSON.stringify(c)); b.id = uid('c'); b.ts = srcT; b.texts.forEach(function (t) { t.id = uid('t'); }); b.fadeIn = 0; c.te = srcT; c.fadeOut = 0; S.clips.splice(i + 1, 0, b); at = i + 1; }
    S.clips.splice(at, 0, fz); S.sel = fz.id; changed(); renderStrip(); renderPanel(); layoutStage(); seekTo(starts()[at]); note('Frame frozen for 2 s. Change its length under Clip.');
  }

  function seekToLocal(l) { seekTo(starts()[curIdx()] + l); }
  function splitClip() {
    var c = curClip(); if (!c) return; var as = asOf(c); if (as.kind !== 'video') return; var L = locate(PL.t), srcT = c.ts + L.local * c.speed;
    if (srcT - c.ts < .3 || c.te - srcT < .3) { note('Move the playhead into the clip (at least 0.3 s from either end) to split it.', true); return; }
    commit(); stopPlay(); var b = JSON.parse(JSON.stringify(c)); b.id = uid('c'); b.ts = srcT; b.texts.forEach(function (t) { t.id = uid('t'); }); c.te = srcT; S.clips.splice(curIdx() + 1, 0, b); S.sel = b.id; changed(); renderStrip(); renderPanel(); seekTo(starts()[curIdx()]);
  }
  /* stage gestures: tap = play/pause, drag text, drag picture (Crop tab), pinch zoom (Crop tab) */
  function bindStage() {
    var ptr = {}, mode = '', g0 = null, moved = false;
    var norm = function (e) { var r = R.stage.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, w: r.width, h: r.height }; };
    R.stage.addEventListener('pointerdown', function (e) {
      if (e.target.closest('[data-act="play"]')) return; try { R.stage.setPointerCapture(e.pointerId); } catch (_) { } ptr[e.pointerId] = { x: e.clientX, y: e.clientY }; moved = false; var ids = Object.keys(ptr), c = curClip();
      if (ids.length === 2 && TAB === 'crop' && c) { var a = ptr[ids[0]], b = ptr[ids[1]]; mode = 'pinch'; g0 = { d: Math.hypot(a.x - b.x, a.y - b.y), z: c.zoom, did: false }; return; }
      if (ids.length > 1) return; var n = norm(e); mode = 'tap'; g0 = { x: n.x, y: n.y, c: c, did: false };
      if (c && !PL.playing) { var hit = null; for (var i = boxes.length - 1; i >= 0; i--) { var bx = boxes[i]; if (n.x >= bx.x0 && n.x <= bx.x1 && n.y >= bx.y0 && n.y <= bx.y1) { hit = bx; break; } } if (hit) { mode = 'text'; g0.tid = hit.id; var tx = c.texts.filter(function (t) { return t.id === hit.id; })[0]; g0.tx = tx.x; g0.ty = tx.y; if (selText !== hit.id || TAB !== 'text') { selText = hit.id; setTab('text'); } } else if (TAB === 'crop') { mode = 'pan'; g0.px = c.px; g0.py = c.py; } }
    });
    R.stage.addEventListener('pointermove', function (e) {
      if (!ptr[e.pointerId]) return; ptr[e.pointerId] = { x: e.clientX, y: e.clientY }; var c = curClip(); if (!c) return;
      if (mode === 'pinch') { var ids = Object.keys(ptr); if (ids.length < 2) return; var a = ptr[ids[0]], b = ptr[ids[1]]; if (!g0.did) { commit(); g0.did = true; } c.zoom = clamp(g0.z * Math.hypot(a.x - b.x, a.y - b.y) / g0.d, 1, 4); moved = true; drawPreview(); var z = $('[data-r="zoom"]', R.panel); if (z) { z.value = c.zoom; var zl = $('[data-v="zoom"]', R.panel); if (zl) zl.textContent = c.zoom.toFixed(2) + '×'; } return; }
      var n = norm(e), dx = n.x - g0.x, dy = n.y - g0.y; if (!moved && Math.hypot(dx * n.w, dy * n.h) < 6) return; moved = true;
      if (mode === 'text') { var t = c.texts.filter(function (x) { return x.id === g0.tid; })[0]; if (!t) return; if (!g0.did) { commit(); g0.did = true; } t.x = clamp(g0.tx + dx, .04, .96); t.y = clamp(g0.ty + dy, .04, .96); drawPreview(); }
      else if (mode === 'pan') { if (!g0.did) { commit(); g0.did = true; } var gm = geom(c, asOf(c), projectAspect(S)); if (gm.sx > 1e-4) c.px = clamp(g0.px - dx * gm.vx / gm.sx, -1, 1); if (gm.sy > 1e-4) c.py = clamp(g0.py - dy * gm.vy / gm.sy, -1, 1); drawPreview(); }
    });
    var up = function (e) {
      if (!ptr[e.pointerId]) return; delete ptr[e.pointerId];
      if (Object.keys(ptr).length === 0) { if (mode === 'tap' && !moved) { if (keyPick && g0) pickKeyAt(g0.x, g0.y); else if (PL.playing) stopPlay(); else play(); } else if (moved) changed(); mode = ''; g0 = null; }
    };
    R.stage.addEventListener('pointerup', up); R.stage.addEventListener('pointercancel', up);
  }

  /* ------------------------------------------------------------------ publish */
  var ctlPub = null, covering = 0;
  var outKind = function () { return S.clips.length === 1 && asOf(S.clips[0]).kind === 'image' ? 'photo' : 'video'; };
  function renderTags() { var t = $('[data-tags]'); t.innerHTML = S.tags.map(function (g, i) { return '<span class="st-tag">#' + esc(g) + '<button type="button" data-tagrm="' + i + '" aria-label="Remove ' + esc(g) + '">' + I.x + '</button></span>'; }).join(''); }
  function addTag() { var inp = $('[data-tagin]'), v = inp.value.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 30); inp.value = ''; if (!v) return; if (S.tags.length >= 10) { note('Up to 10 hashtags per post.', true); return; } if (S.tags.some(function (x) { return x.toLowerCase() === v.toLowerCase(); })) return; S.tags.push(v); renderTags(); persistSoon(); }
  function renderPublish() {
    $('[data-cap]').value = S.caption; $('[data-desc]').value = S.desc; renderTags(); status('');
    var k = outKind(), tl = totalLen(); $('[data-pubsum]').textContent = k === 'photo' ? 'Photo' : S.clips.length + (S.clips.length === 1 ? ' clip' : ' clips') + ' · ' + fmtT(tl);
    var how = isPristine() ? 'Your original file is uploaded as it is.' : (k === 'photo' ? 'Your edits are applied to the photo before it uploads.' : 'Your edits are applied by this device while it prepares the video (about ' + fmtT(tl) + '). Keep BMN open until it finishes.');
    $('[data-pubfmt]').textContent = how + (!isPristine() && k === 'video' && !canRecord() ? ' This browser cannot prepare edited video.' : '');
    $('[data-covercard]').hidden = k === 'photo'; buildCovers();
    try { W.BMNVX && BMNVX.schema().then(function (ok) { var c = $('[data-vx-pub]'); if (c) c.hidden = !ok; }); } catch (_) { }
  }
  /* schedule / trial choices; a bad time stops here, before any upload starts */
  function pubOptions() {
    var o = { extra: {}, at: null, err: '' }, c = $('[data-vx-pub]'); if (!c || c.hidden) return o;
    var v = $('[data-sched]').value;
    if (v) { var d = new Date(v); if (isNaN(d.getTime()) || d.getTime() < Date.now() + 60000) { o.err = 'Pick a time at least a minute from now, or clear the schedule to publish now.'; return o; } o.at = d; o.extra.status = 'scheduled'; o.extra.publish_at = d.toISOString(); }
    if ($('[data-trial]').checked) o.extra.trial = true;
    return o;
  }
  async function buildCovers() {
    var tok = ++covering; if (outKind() === 'photo') { prevFrame(); return; }
    if (S.cover && S.cover.ver === S.ver && S.cover.items.length) { renderCovers(); return; }
    var keepCustom = S.cover && S.cover.custom; S.cover = { ver: S.ver, items: [], sel: 0, custom: keepCustom || null }; renderCovers(); $('[data-covernote]').textContent = 'Preparing frames…';
    var tl = totalLen(), fr = [.02, .2, .4, .6, .8, .97], sz = outSize(S, 720);
    for (var i = 0; i < fr.length; i++) {
      if (tok !== covering || step !== 'publish') return;
      try { var bl = await frameAt(Math.min(tl - .05, tl * fr[i]), sz[0], sz[1]); if (bl) S.cover.items.push({ blob: bl, url: URL.createObjectURL(bl) }); } catch (_) { }
      renderCovers();
    }
    if (tok === covering && S.wantCover != null) { var wc = S.wantCover; S.wantCover = null; if (wc === -1 && S.cover.custom) S.cover.sel = -1; else if (wc >= 0 && S.cover.items[wc]) S.cover.sel = wc; renderCovers(); }
    if (tok === covering) $('[data-covernote]').textContent = S.cover.items.length ? 'Choose the frame people see first.' : 'Frames could not be prepared. BMN will use the first frame.';
  }
  function prevFrame() { var img = $('[data-pubprev]'), a = asOf(S.clips[0]); img.src = a.thumb; }
  function renderCovers() {
    var c = S.cover; if (!c) return; var h = c.items.map(function (it, i) { return '<button type="button" class="st-cv" data-cvsel="' + i + '" aria-pressed="' + (c.sel === i) + '" aria-label="Cover frame ' + (i + 1) + '"><img alt="" src="' + it.url + '"></button>'; }).join('');
    if (c.custom) h += '<button type="button" class="st-cv" data-cvsel="-1" aria-pressed="' + (c.sel === -1) + '" aria-label="Your cover image"><img alt="" src="' + c.custom.url + '"></button>';
    h += '<button type="button" class="st-cv" data-act="pickcover" aria-label="Choose a cover image">' + I.photo + '<span>Your image</span></button>';
    $('[data-covers]').innerHTML = h; var cur = c.sel === -1 ? (c.custom && c.custom.url) : (c.items[c.sel] && c.items[c.sel].url); if (cur) $('[data-pubprev]').src = cur;
  }
  function selectCover(i) { if (!S.cover) return; S.cover.sel = i; renderCovers(); }
  function status(m, err) { var s = $('[data-status]'); if (s) { s.textContent = m || ''; s.classList.toggle('st-err', !!err); } }
  function prog(p, label) { $('.st-bar i').style.width = Math.round(p * 100) + '%'; $('.st-bar').setAttribute('aria-valuenow', Math.round(p * 100)); $('[data-phase]').textContent = label + (p > 0 && p < 1 ? ' ' + Math.round(p * 100) + '%' : ''); }
  async function publish() {
    if (busyPub) return;
    if (!S.clips.length) { status('Choose a photo or video first.', true); return; }
    if (!navigator.onLine) { status('You are offline. Your post is kept; reconnect and tap Publish.', true); return; }
    var sb = SB(); if (!sb) { status('Community is still connecting. Try again in a moment.', true); return; }
    var sess = null; try { sess = (await sb.auth.getSession()).data.session; } catch (_) { }
    if (!sess || !sess.user) { status('Sign in to publish. Your post is kept.', true); try { W.requestCommunityAuth && W.requestCommunityAuth('create'); } catch (_) { } return; }
    try { var r = await sb.rpc('bmn_my_account_status'); var d = r && r.data; if (Array.isArray(d)) d = d[0]; var st = d && String(d.account_status || 'active'); if (st && st !== 'active') { status('Posting is unavailable while this account is ' + st + '.', true); return; } } catch (_) { }
    var kind = outKind(), pristine = isPristine();
    if (kind === 'video' && !pristine && !canRecord()) { status('This browser cannot prepare an edited video. Remove your edits to post the original, or use Chrome/Safari on a newer device.', true); return; }
    if (kind === 'video' && !pristine && totalLen() > MAX_TOTAL) { status('Edited videos can be up to ' + fmtT(MAX_TOTAL) + ' long here. Yours is ' + fmtT(totalLen()) + '. Trim it or remove a clip.', true); return; }
    var popt = pubOptions(); if (popt.err) { status(popt.err, true); return; }
    var text = [S.caption.trim(), S.desc.trim(), S.tags.map(function (t) { return '#' + t; }).join(' ')].filter(Boolean).join('\n\n');
    busyPub = true; root.classList.add('busy'); $('[data-act="publish"]').disabled = true; $('[data-act="toedit2"]').disabled = true; status('');
    ctlPub = { cancel: false, prog: function (p) { prog(p * .5, 'Preparing video'); } };
    if (!ctxAudio() && !pristine) { /* no WebAudio: the recorded video will carry no sound */ }
    var ctx0 = ctxAudio(); if (ctx0 && ctx0.state === 'suspended') ctx0.resume().catch(function () { });
    try {
      var verAtStart = S.ver;
      if (!S.up || S.up.ver !== verAtStart) {
        var file, thumb = null;
        if (pristine) file = asOf(S.clips[0]).file;
        else if (kind === 'photo') { prog(.05, 'Preparing photo'); file = await exportPhoto(); }
        else { prog(0, 'Preparing video'); file = await exportVideo(ctlPub); }
        if (ctlPub.cancel) throw new Error('cancelled');
        if (file.size > maxBytes(file)) throw new Error('The finished file is ' + fmtS(file.size) + ', above the ' + Math.round(maxBytes(file) / 1048576) + ' MB limit.');
        if (file.silentNote) note('This browser could not record the original sound, so the video will be silent.', true);
        if (kind === 'video') {
          prog(.52, 'Cover'); var cv = S.cover, cfile = null;
          if (cv && cv.sel === -1 && cv.custom) cfile = cv.custom.file; else if (cv && cv.items[cv.sel] && cv.ver === S.ver) cfile = new File([cv.items[cv.sel].blob], 'bmn-cover-' + Date.now() + '.jpg', { type: 'image/jpeg' });
          else { try { cfile = await bmnCreateVideoThumbnail(file); } catch (_) { cfile = null; } }
          if (cfile) { try { thumb = await uploadCommunityFile(cfile, 'thumbnails'); } catch (_) { thumb = null; } }
        }
        if (ctlPub.cancel) throw new Error('cancelled');
        var media;
        prog(kind === 'video' ? .55 : .3, 'Uploading');
        if (kind === 'video') { if (!(W.bmnCV20 && W.bmnCV20.upload)) throw new Error('The upload service is not ready. Please reload and try again.'); media = await W.bmnCV20.upload(file, function (p) { prog(.55 + p * .4, 'Uploading'); }); }
        else media = await uploadCommunityFile(file, 'posts', function (p) { prog(.3 + (p || 0) / 100 * .65, 'Uploading'); });
        S.up = { ver: verAtStart, media: media, thumb: thumb, file: file };
      }
      if (ctlPub.cancel) throw new Error('cancelled');
      prog(.97, 'Saving post');
      var res = await bmnInsertPost(sb, sess.user.id, bmnDeriveTitle(text, S.up.file, ''), text, S.up.media, S.up.thumb, popt.extra);
      if (res && res.error) throw res.error;
      if (S.draftId) dropDraftRow(S.draftId);
      prog(1, 'Published'); var tm = 0;
      clearDraft(); closeStudio(true); note(popt.at ? ('Scheduled for ' + popt.at.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + '.') : popt.extra.trial ? 'Your trial post is live for a small audience.' : 'Your post is live on BMN.');
      try { var sc = $('[data-sched]'), tr = $('[data-trial]'); if (sc) sc.value = ''; if (tr) tr.checked = false; } catch (_) { }
      try { await loadCommunityPosts(); } catch (_) { }
      try { W.dispatchEvent(new CustomEvent('bmn:post-published')); W.LGTT && LGTT.refreshProfile && LGTT.refreshProfile(); W.LGTT && LGTT.patchCounts && LGTT.patchCounts(); } catch (_) { }
      W.__cvAllowFeed = true; try { W.LGTT && LGTT.setView && LGTT.setView('feed'); } catch (_) { } W.__cvAllowFeed = false;
    } catch (err) {
      var m = String(err && err.message || err);
      if (m === 'cancelled') status('Cancelled. Your post is still here.');
      else { var f = m; try { f = bmnFriendlyPostError(err) || m; } catch (_) { } status((S.up ? 'The media uploaded, but saving the post failed: ' : 'Could not publish: ') + f + ' Tap Publish to retry.', true); }
    } finally { busyPub = false; ctlPub = null; if (root) { root.classList.remove('busy'); var pb = $('[data-act="publish"]'); if (pb) pb.disabled = false; var bk = $('[data-act="toedit2"]'); if (bk) bk.disabled = false; } }
  }

  /* ------------------------------------------------------------------ draft: survives an iOS page reload while the picker or camera is open */
  var draftInfo = null, saveT = 0, DBN = 'bmn-studio';
  function idb() { return new Promise(function (res, rej) { try { var r = indexedDB.open(DBN, 1); r.onupgradeneeded = function () { r.result.createObjectStore('p'); r.result.createObjectStore('f'); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; } catch (e) { rej(e); } }); }
  var rq = function (r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); };
  function persistSoon() { if (!isOpen()) return; clearTimeout(saveT); saveT = setTimeout(persistNow, 800); }
  async function persistNow() {
    if (!isOpen() || !S.clips.length) return;
    try {
      var db = await idb(), rec = { t: Date.now(), open: true, step: step, n: S.clips.length, snap: JSON.parse(snap()), caption: S.caption, desc: S.desc, tags: S.tags, assets: {} };
      Object.keys(S.assets).forEach(function (id) { var a = S.assets[id]; rec.assets[id] = { kind: a.kind, name: a.file.name, type: a.file.type }; });
      var tx = db.transaction(['p', 'f'], 'readwrite'), fs = tx.objectStore('f');
      Object.keys(S.assets).forEach(function (id) { var a = S.assets[id]; if (!a.saved) { fs.put(a.file, id); a.saved = true; } });
      tx.objectStore('p').put(rec, 'cur');
    } catch (_) { }
  }
  async function clearDraft() { clearTimeout(saveT); draftInfo = null; try { var db = await idb(), tx = db.transaction(['p', 'f'], 'readwrite'); tx.objectStore('p').clear(); tx.objectStore('f').clear(); } catch (_) { } }
  async function readDraft() { try { var db = await idb(); return await rq(db.transaction('p').objectStore('p').get('cur')); } catch (_) { return null; } }
  async function resumeDraft() {
    var rec = await readDraft(); if (!rec) { draftInfo = null; renderSelect(); return; } setLoading(true);
    try {
      var db = await idb(), fs = db.transaction('f').objectStore('f'), ok = true;
      for (var id in rec.assets) { var blob = await rq(fs.get(id)); if (!blob) { ok = false; continue; } var m = rec.assets[id]; var f = new File([blob], m.name || 'media', { type: m.type || blob.type }); if (m.kind === 'audio') { S.assets[id] = { id: id, kind: 'audio', file: f, url: URL.createObjectURL(f), el: null, saved: true }; } else { var a = await makeAsset(f, id); a.saved = true; } }
      applySnap(JSON.stringify(rec.snap)); S.clips = S.clips.filter(function (c) { return S.assets[c.a]; }); S.caption = rec.caption || ''; S.desc = rec.desc || ''; S.tags = rec.tags || []; if (!curClip() && S.clips[0]) S.sel = S.clips[0].id;
      draftInfo = null; undo = []; redo = [];
      if (!S.clips.length) { renderSelect(); note('The saved media could not be opened.', true); } else go(rec.step === 'publish' ? 'publish' : rec.step === 'select' ? 'select' : 'edit');
      if (!ok) note('Some saved media was no longer available.', true);
    } catch (_) { note('Your saved post could not be restored.', true); } finally { setLoading(false); }
  }

  /* ------------------------------------------------------------------ open / close / integration */
  function guards() {
    try { var L = W.LGTT; if (L && !L.__stGuard) { L.__stGuard = 1; var sv = L.setView; L.setView = function (v) { if (v === 'feed' && (isOpen() || (pickAt && Date.now() - pickAt < 120000)) && !W.__cvAllowFeed) return; return sv.apply(this, arguments); }; } } catch (_) { }
    if (!W.__stEsc) { W.__stEsc = 1; D.addEventListener('keydown', function (e) { if (e.key !== 'Escape' || !isOpen() || e.defaultPrevented) return; var dlg = root && root.querySelector('[data-dlg].open'); if (dlg) { e.preventDefault(); var no = dlg.querySelector('[data-d="no"]'); if (no) no.click(); return; } e.preventDefault(); backStep(false); }); }
    if (!W.__stPop) { W.__stPop = 1; W.addEventListener('popstate', function (e) { if (!isOpen() || ignorePop) return; e.stopImmediatePropagation(); if (popOnce()) backStep(true); }, true); }
    /* Reels (index.html) routes its own popstate through bmnBackStep: answering here keeps Reels open behind the uploader. */
    W.__bmnStudioBack = function () { if (!isOpen()) return false; if (popOnce()) backStep(true); return true; };
  }
  var ignorePop = false, lastPop = 0;
  function popOnce() { var t = Date.now(); if (t - lastPop < 120) return false; lastPop = t; return true; }
  async function backStep(fromPop) {
    if (busyPub) { if (fromPop) { try { history.pushState({ bmnStudio: 1 }, ''); } catch (_) { } } return; }
    if (step === 'publish') { go('edit'); if (fromPop) { try { history.pushState({ bmnStudio: 1 }, ''); } catch (_) { } } return; }
    if (step === 'drafts') { go('select'); if (fromPop) { try { history.pushState({ bmnStudio: 1 }, ''); } catch (_) { } } return; }
    if (step === 'edit') { go('select'); if (fromPop) { try { history.pushState({ bmnStudio: 1 }, ''); } catch (_) { } } return; }
    var ok = await closeStudio(false, fromPop); if (!ok && fromPop) { try { history.pushState({ bmnStudio: 1 }, ''); } catch (_) { } }
  }
  function open(opts) {
    build(); guards(); var wasOpen = root.classList.contains('open'); root.classList.add('open'); D.documentElement.style.overscrollBehavior = 'none';
    try { if (W.LGTT && W.LGTT.resume) W.LGTT.resume(); } catch (_) { }   /* tell the FYP player the Studio now covers it (pauses the video behind) */
    if (!wasOpen && W.BMNMotion) { try { W.BMNMotion.enter(root, { kind: 'over' }); } catch (_) { } }   // liquid open from the control that was tapped
    if (root.style.height === '' && W.visualViewport) root.style.height = W.visualViewport.height + 'px';
    try { if (!(history.state && history.state.bmnStudio)) history.pushState({ bmnStudio: 1 }, ''); } catch (_) { }
    paintLive(); refreshDraftCount();
    if (!S.clips.length) { go('select'); readDraft().then(function (r) { if (r && Date.now() - r.t < 24 * 3600e3 && r.n) { draftInfo = { n: r.n }; if (isOpen() && step === 'select' && !S.clips.length) renderSelect(); } }); } else go(step === 'select' ? 'select' : step);
  }
  async function closeStudio(published, fromPop) {
    if (!isOpen()) return true;
    if (DR.saving) return false;
    if (!published && S.clips.length) {
      var can = !!(await userId()), ans = await askRaw(can ? 'Save this post as a draft, or discard it? Discarding removes your selection and edits.' : 'Discard this post? Your selection and edits will be removed.', 'Discard', 'Keep editing', can ? 'Save draft' : null);
      if (ans === 'no') return false;
      if (ans === 'mid') { var saved = await saveCloudDraft(); if (!saved) return false; }
    }
    stopPlay(); busyPub = false; D.documentElement.style.overscrollBehavior = '';
    var hideRoot = function () { root.classList.remove('open', 'busy'); root.style.transform = ''; try { if (W.LGTT && W.LGTT.resume) W.LGTT.resume(); } catch (_) { } };
    if (!(W.BMNMotion && W.BMNMotion.exit(root, { kind: 'over', finish: hideRoot }))) hideRoot();   // liquid close back into where it came from
    S.clips.forEach(function () { }); Object.keys(S.assets).forEach(function (id) { var a = S.assets[id]; try { URL.revokeObjectURL(a.url); } catch (_) { } if (a.el && a.kind === 'video') { try { a.el.removeAttribute('src'); a.el.load(); a.el.remove(); } catch (_) { } } });
    if (S.cover) { S.cover.items.forEach(function (i) { try { URL.revokeObjectURL(i.url); } catch (_) { } }); if (S.cover.custom) try { URL.revokeObjectURL(S.cover.custom.url); } catch (_) { } }
    if (extEl) { try { extEl.pause(); extEl.remove(); } catch (_) { } } ovCache = {}; S = fresh(); undo = []; redo = []; PL = { t: 0, playing: false, raf: 0, cur: null, tok: 0 }; extEl = null; selText = null; TAB = 'clip'; step = 'select'; clearDraft();
    if (!fromPop) { try { if (history.state && history.state.bmnStudio) { ignorePop = true; W.__bmnCamSwallow = 1; history.back(); setTimeout(function () { ignorePop = false; W.__bmnCamSwallow = 0; }, 600);   /* the pop is our own: keep Reels open behind the uploader */ } } catch (_) { } }
    return true;
  }
  var sessionOk = function () { try { return !!(W.bmnSession || (typeof bmnSession !== 'undefined' && bmnSession)); } catch (_) { return false; } };

  /* ------------------------------------------------------------------ camera first + cloud drafts (public.bmn_drafts) */
  var DR = { saving: false, list: null }, DRAFT_TABLE = 'bmn_drafts';
  var userId = async function () { var sb = SB(); if (!sb) return null; try { var r = await sb.auth.getSession(); return (r && r.data && r.data.session && r.data.session.user && r.data.session.user.id) || null; } catch (_) { return null; } };
  var canLive = function () { return !!(W.bmnLiveCamera && navigator.mediaDevices && navigator.mediaDevices.getUserMedia); };
  function openCam() {
    if (!canLive()) { open(); return; }
    W.bmnLiveCamera(function (f) {
      var list = Array.isArray(f) ? f : [f]; open();
      addFiles(list).then(function () { if (isOpen() && S.clips.length) go('edit'); });
    }, {
      studio: true, onGallery: function () { openUploader(); }, onUnsupported: function () { open(); },
      onDrafts: function () { open(); go('drafts'); }
    });
  }
  function paintLive() { var el = root && root.querySelector('.st-live'); if (el) el.hidden = !canLive(); }
  var dstr = function (iso) { try { var d = new Date(iso), n = Date.now() - d.getTime(); if (n < 60e3) return 'just now'; if (n < 3600e3) return Math.round(n / 60e3) + ' min ago'; if (n < 86400e3) return Math.round(n / 3600e3) + ' h ago'; return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); } catch (_) { return ''; } };
  var signedRef = async function (ref) { if (!ref) return ''; if (/^https?:|^blob:|^data:/i.test(ref)) return ref; try { return await resolveStorageUrl(ref); } catch (_) { return ''; } };
  async function listDrafts() {
    var sb = SB(), me = await userId(); if (!sb || !me) return [];
    var r = await sb.from(DRAFT_TABLE).select('id,caption,media_ref,poster_ref,hashtags,options,status,updated_at').eq('user_id', me).eq('status', 'draft').order('updated_at', { ascending: false }).limit(50);
    if (r.error) throw r.error; DR.list = r.data || []; return DR.list;
  }
  async function refreshDraftCount() {
    try { var l = await listDrafts(), el = root && root.querySelector('[data-drcount]'); if (el) el.textContent = l.length ? l.length + (l.length === 1 ? ' unfinished post' : ' unfinished posts') : 'No drafts yet'; } catch (_) { }
  }
  async function renderDrafts() {
    var box = $('[data-drlist]'), nt = $('[data-drnote]'); box.innerHTML = ''; nt.classList.remove('st-err'); nt.textContent = 'Loading your drafts…';
    var l; try { l = await listDrafts(); } catch (e) { nt.classList.add('st-err'); nt.textContent = 'Drafts could not be loaded. Check your connection and try again.'; return; }
    if (step !== 'drafts') return;
    if (!l.length) { nt.textContent = 'No drafts yet. Tap Save draft on the publish screen to keep a post for later.'; return; }
    nt.textContent = '';
    box.innerHTML = l.map(function (d) { var o = d.options || {}, n = o.clips || 1; return '<div class="st-dr st-glass" data-did="' + d.id + '"><div class="th"><img alt="" data-dimg></div><div class="tx"><b></b><span class="st-note">' + n + (n === 1 ? ' clip' : ' clips') + ' · ' + dstr(d.updated_at) + '</span></div><div class="ac"><button type="button" class="st-pill st-pri" data-act="dr-open">Continue</button><button type="button" class="st-ib" data-act="dr-del" aria-label="Delete draft">' + I.x + '</button></div></div>'; }).join('');
    l.forEach(function (d) { var el = box.querySelector('[data-did="' + d.id + '"]'); if (!el) return; el.querySelector('b').textContent = d.caption || 'Untitled draft'; signedRef(d.poster_ref).then(function (u) { var im = el.querySelector('[data-dimg]'); if (im && u) im.src = u; }); });
  }
  async function dropDraftRow(id) { var sb = SB(), me = await userId(); if (!sb || !me || !id) return; try { await sb.from(DRAFT_TABLE).delete().eq('id', id).eq('user_id', me); } catch (_) { } DR.list = null; }
  async function deleteCloudDraft(id) {
    var d = (DR.list || []).filter(function (x) { return x.id === id; })[0];
    var ok = await ask('Delete this draft? Its clips and edits will be removed and this cannot be undone.', 'Delete', 'Keep'); if (!ok) return;
    var sb = SB(), me = await userId(); if (!sb || !me) return;
    var r = await sb.from(DRAFT_TABLE).delete().eq('id', id).eq('user_id', me);
    if (r && r.error) { note('The draft could not be deleted: ' + (r.error.message || 'try again'), true); return; }
    /* Photo originals live in the user's own drafts folder and can be removed. Videos are on R2, which has no delete route in the media API. */
    try { var paths = []; var o = (d && d.options) || {}; Object.keys(o.assets || {}).forEach(function (k) { var rf = String(o.assets[k].ref || ''); if (rf.indexOf('storage:' + me + '/drafts/') === 0) paths.push(rf.slice(8)); }); [d && d.poster_ref, o.cover && o.cover.ref].forEach(function (rf) { rf = String(rf || ''); if (rf.indexOf('storage:' + me + '/drafts/') === 0) paths.push(rf.slice(8)); }); if (paths.length) await sb.storage.from('community-media').remove(paths); } catch (_) { }
    if (S.draftId === id) S.draftId = null; DR.list = null; if (step === 'drafts') renderDrafts(); refreshDraftCount();
  }
  async function saveCloudDraft() {
    if (DR.saving) return false;
    if (!S.clips.length) { note('Add a photo or video first.', true); return false; }
    var sb = SB(), me = await userId(); if (!sb || !me) { note('Sign in to save a draft.', true); return false; }
    if (navigator.onLine === false) { note('You are offline. Reconnect to save a draft; your post is still open here.', true); return false; }
    DR.saving = true; root.classList.add('busy'); setLoading(true);
    var sd = $('[data-act="savedraft"]'); if (sd) { sd.disabled = true; sd.textContent = 'Saving…'; }
    try {
      var used = {}; S.clips.forEach(function (c) { used[c.a] = 1; }); var ids = Object.keys(used), n = 0;
      for (var i = 0; i < ids.length; i++) {
        var a = S.assets[ids[i]]; if (!a || a.kind === 'audio' || a.ref) continue;
        n++; note('Saving draft… media ' + n);
        a.ref = await uploadCommunityFile(a.file, a.kind === 'video' ? 'posts' : 'drafts');
      }
      var first = S.assets[S.clips[0].a];
      if (first && first.thumb && (!S.posterRef || S.posterOf !== first.id)) {
        var pb = await (await fetch(first.thumb)).blob(); S.posterRef = await uploadCommunityFile(new File([pb], 'draft-poster.jpg', { type: 'image/jpeg' }), 'drafts'); S.posterOf = first.id;
      }
      var cov = S.cover && S.cover.custom; if (cov && !cov.ref) cov.ref = await uploadCommunityFile(cov.file || new File([await (await fetch(cov.url)).blob()], 'draft-cover.jpg', { type: 'image/jpeg' }), 'drafts');
      var assets = {}; ids.forEach(function (id) { var a = S.assets[id]; if (a && a.ref && a.kind !== 'audio') assets[id] = { kind: a.kind, ref: a.ref, name: a.file && a.file.name, type: a.file && a.file.type, w: a.w, h: a.h, dur: a.dur }; });
      var row = { caption: S.caption || '', media_ref: assets[S.clips[0].a] ? assets[S.clips[0].a].ref : null, poster_ref: S.posterRef || null, hashtags: S.tags.slice(), status: 'draft', updated_at: new Date().toISOString(),
        options: { v: 1, step: step === 'publish' ? 'publish' : 'edit', desc: S.desc || '', snap: JSON.parse(snap()), assets: assets, clips: S.clips.length, cover: { sel: S.cover ? S.cover.sel : null, ref: cov ? cov.ref : null }, audioDropped: !!S.audio.ext } };
      var r;
      if (S.draftId) { r = await sb.from(DRAFT_TABLE).update(row).eq('id', S.draftId).eq('user_id', me).select('id'); if (r.error) throw r.error; if (!r.queued && !(r.data && r.data.length)) S.draftId = null; }
      if (!S.draftId) { row.user_id = me; r = await sb.from(DRAFT_TABLE).insert(row).select('id').single(); if (r.error) throw r.error; if (r.data && r.data.id) S.draftId = r.data.id; }
      DR.list = null; return true;
    } catch (e) {
      note('The draft could not be saved' + (e && e.message ? ': ' + e.message : '.') + ' Your post is still open; try again.', true); return false;
    } finally {
      DR.saving = false; setLoading(false); if (root) root.classList.remove('busy'); var sd2 = $('[data-act="savedraft"]'); if (sd2) { sd2.disabled = false; sd2.textContent = 'Save draft'; }
    }
  }
  var openingDraft = false;
  async function openCloudDraft(id) {
    if (openingDraft) return; var d = (DR.list || []).filter(function (x) { return x.id === id; })[0]; if (!d) return;
    if (S.clips.length) { var okr = await ask('Open this draft? The post you have open now will be discarded.', 'Open draft', 'Keep current'); if (!okr) return; }
    openingDraft = true; var nt = $('[data-drnote]'); setLoading(true); nt.classList.remove('st-err'); nt.textContent = 'Opening draft…';
    try {
      var o = d.options || {}, assets = o.assets || {}, keys = Object.keys(assets), bad = 0;
      Object.keys(S.assets).forEach(function (k) { try { URL.revokeObjectURL(S.assets[k].url); } catch (_) { } });
      S = fresh(); undo = []; redo = []; PL = { t: 0, playing: false, raf: 0, cur: null, tok: 0 };
      for (var i = 0; i < keys.length; i++) {
        var m = assets[keys[i]];
        try {
          var url = await signedRef(m.ref); if (!url) throw new Error('url');
          var resp = await fetch(url, { mode: 'cors' }); if (!resp.ok) throw new Error('http ' + resp.status);
          var blob = await resp.blob(), f = new File([blob], m.name || 'media', { type: m.type || blob.type });
          var a = await makeAsset(f, keys[i]); a.ref = m.ref;
        } catch (_) { bad++; }
      }
      if (!Object.keys(S.assets).length) { S = fresh(); nt.classList.add('st-err'); nt.textContent = 'This draft’s media could not be opened. Check your connection and try again.'; return; }
      var sn = o.snap || { clips: [], sel: null, aspect: 'orig', g: S.g, audio: S.audio }; sn.clips = (sn.clips || []).filter(function (c) { return S.assets[c.a]; });
      if (!sn.clips.length) { S = fresh(); nt.classList.add('st-err'); nt.textContent = 'This draft has no usable clips.'; return; }
      sn.audio = sn.audio || {}; if (sn.audio.ext && !S.assets[sn.audio.ext]) sn.audio.ext = null;
      applySnap(JSON.stringify(sn)); S.draftId = d.id; S.caption = d.caption || ''; S.desc = o.desc || ''; S.tags = (d.hashtags || []).slice(); S.posterRef = d.poster_ref || null; S.posterOf = S.clips[0] && S.clips[0].a;
      var cv = o.cover || {}; S.wantCover = cv.sel == null ? null : cv.sel;
      if (cv.ref) { try { var cu = await signedRef(cv.ref), cb = await (await fetch(cu, { mode: 'cors' })).blob(); S.cover = { ver: -1, items: [], sel: -1, custom: { url: URL.createObjectURL(cb), file: new File([cb], 'cover.jpg', { type: cb.type || 'image/jpeg' }), ref: cv.ref } }; } catch (_) { } }
      $('[data-cap]').value = S.caption; $('[data-desc]').value = S.desc; try { renderTags(); } catch (_) { }
      go('edit');
      var msgs = []; if (bad) msgs.push(bad + ' clip' + (bad === 1 ? '' : 's') + ' could not be opened and ' + (bad === 1 ? 'was' : 'were') + ' left out.'); if (o.audioDropped) msgs.push('The music file was not kept in the draft. Add it again in Audio.');
      if (msgs.length) note(msgs.join(' '), true);
    } catch (e) { nt.classList.add('st-err'); nt.textContent = 'The draft could not be opened: ' + (e && e.message || 'try again'); }
    finally { openingDraft = false; setLoading(false); }
  }
  function openGuarded() { if (!sessionOk()) { try { if (W.requestCommunityAuth) { W.requestCommunityAuth('create'); return; } } catch (_) { } } if (isOpen() || S.clips.length || !canLive()) { open(); return; } openCam(); }
  /* UPLOAD (distinct from camera-first Create): opens the Studio and, from the same tap, the phone's photo/video picker.
     iOS Safari only opens a file input from a genuine user gesture, so the click happens synchronously here (callers must be inside the tap handler or a
     timeout of it). If the picker is dismissed the Studio stays on its media step with the Video / Photo / Photos & videos buttons, Close and Back. */
  var upAt = 0;
  function openUploader() {
    if (!sessionOk()) { try { if (W.requestCommunityAuth) { W.requestCommunityAuth('create'); return; } } catch (_) { } }
    if (Date.now() - upAt < 700) return; upAt = Date.now();   // a double tap must not open two pickers / two overlays
    var resume = S.clips.length; open();
    if (resume || !root) return;
    var inp = root.querySelector('[data-in="lib"]'); if (!inp) return;
    pickAt = Date.now(); try { inp.click(); } catch (_) { pickAt = 0; }
  }
  function install() {
    if (!hasGL()) { W.bmnStudio = { supported: false }; return; }
    W.bmnStudio = { supported: true, open: openGuarded, openUploader: openUploader, state: function () { return S; }, add: function (f) { open(); return addFiles([f]); }, openHub: open, openCamera: openCam, drafts: { list: listDrafts, save: saveCloudDraft, open: openCloudDraft } };
    W.bmnOpenCamera = openGuarded; W.bmnShowCreateComposer = function () { openUploader(); return true; };   /* "Upload an edit" / photo / video actions -> the uploader; only Create/Record go camera-first */
    W.bmnAttachToCreate = function (f) { if (f) { open(); addFiles([f]).then(function () { if (isOpen() && step === 'select' && S.clips.length) go('edit'); }); } };
    if (W.bmnCV20) { W.bmnCV20.open = openUploader; W.bmnCV20.pick = openUploader; }
    /* after an iOS page reload while the picker or camera was open, go straight back to the post */
    setTimeout(async function () { var r = await readDraft(); if (r && r.open && Date.now() - r.t < 30 * 60e3 && r.n && !isOpen()) { open(); resumeDraft(); } }, 1900);
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', install); else install();
})();
