/* bmn-lgs.js - the exact "Liquid Glass Studio" glass maths (https://github.com/iyinchao/liquid-glass-studio, MIT, (c) 2024 Charles Yin),
 * ported from its fragment shader (STEP 9) to plain JavaScript so BMN can use it where WebGL cannot read the page.
 *
 * WHAT THIS FILE GIVES (pure functions, no DOM needed for the maths):
 *   BMNLGS.profile(n, T)         edge factor of the glass bevel: Snell refraction at a rounded rim (thickness T px, index 1.4)
 *   BMNLGS.rimAlpha(n, theta)    white highlight strength (fresnel + glare) at n px inside the edge, normal pointing at angle theta
 *   BMNLGS.field(w, h, r, o)     per-pixel {n: px inside the edge, nx, ny: outward unit normal} of a rounded rectangle
 *   BMNLGS.dispMap(w, h, r, o)   8-bit R/G displacement map for an SVG feDisplacementMap (Chromium/Android) + the scale to use
 *   BMNLGS.rimCanvas(w, h, r, o) RGBA overlay with the fresnel + glare + dark edge, drawn with 2D canvas (works on iPhone Safari)
 *
 * HONEST LIMIT: the original samples the page behind the glass inside WebGL. A web page cannot do that for live HTML on iPhone Safari,
 * so on iPhone the bent-background part is not possible; there you get the exact rim light (fresnel, glare, dark edge) on top of the blur.
 * Android/desktop Chromium get the bent background too, through the displacement map from this file. */
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.BMNLGS = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /* defaults = the studio's own defaults (Controls.tsx / GPUUtils.ts) */
  var DEF = { thickness: 20, index: 1.4, distance: 0.03 /* studio default is 0.05; UI text sits behind small glass, so a gentler bend */, dispersion: 7,
    fresnelRange: 30, fresnelHardness: 0.2, fresnelFactor: 0.2,
    glareRange: 30, glareHardness: 0.2, glareConvergence: 0.5, glareOpposite: 0.8, glareFactor: 0.9, glareAngle: 0,
    darkWidth: 0.7, darkFactor: 0.3, darkRange: 0.75, darkFade: 0.67,
    rimScale: 3.4 /* hairline: the studio rim band (~6 px on a 100 px shape) is squeezed by this factor so it reads as ~0.7 CSS px, like the real iPhone */, nl: 0.5 /* |normal| of the original = 1414 / canvas height in DEVICE pixels: ~0.6 on a phone (2200+ px tall), 1.5 on a 940 px desktop canvas. The studio on an iPhone = thin, faint rim. */ };
  var PI = Math.PI;
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function asin(x) { return Math.asin(clamp(x, -1, 1)); }
  function opt(o) { var r = {}, k; for (k in DEF) r[k] = DEF[k]; if (o) for (k in o) if (o[k] != null) r[k] = o[k]; return r; }

  /* shader: x_R_ratio = 1 - n/T; thetaI = asin(x^2); thetaT = asin(sin(thetaI)/index); edgeFactor = -tan(thetaT - thetaI) (0 beyond T) */
  function profile(n, T, index) {
    if (n >= T) return 0;
    var x = 1 - n / T, ti = asin(x * x), tt = asin(Math.sin(ti) / (index || DEF.index));
    return -Math.tan(tt - ti);
  }
  /* shader: geo = clamp(pow(1 + (-n)/1500 * (500/range)^2 + hardness, 5), 0, 1)  (n = px inside the edge) */
  function geo(n, range, hard) { var b = 1 - n / 1500 * Math.pow(500 / range, 2) + hard; return b <= 0 ? 0 : clamp(Math.pow(b, 5), 0, 1); }
  /* theta: outward normal angle, y UP (as the shader), 0..2PI. returns {f: fresnel alpha, g: glare alpha} (white) */
  function rimParts(n, theta, o) {
    o = o || DEF; n = n * (o.rimScale || 1);
    var fr = geo(n, o.fresnelRange, o.fresnelHardness) * o.fresnelFactor * 0.7 * o.nl;
    var gg = geo(n, o.glareRange, o.glareHardness), ga = (theta - PI / 4 + o.glareAngle) * 2, far = (ga > PI * 1.5 && ga < PI * 3.5) || ga < -PI * 0.5;
    var af = (0.5 + Math.sin(ga) * 0.5) * (far ? 1.2 * o.glareOpposite : 1.2) * o.glareFactor;
    af = clamp(Math.pow(Math.max(af, 0), 0.1 + o.glareConvergence * 2), 0, 1);
    return { f: clamp(fr, 0, 1), g: clamp(af * gg * o.nl, 0, 1) };
  }
  function rimAlpha(n, theta, o) { var p = rimParts(n, theta, o && opt(o)); return 1 - (1 - p.f) * (1 - p.g); }

  /* signed distance + outward normal of a rounded rectangle, pixel-centre sampled. y DOWN here. */
  function field(w, h, r, x, y) {
    var hw = w / 2, hh = h / 2, px = x - hw, py = y - hh, qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
    var ox = Math.max(qx, 0), oy = Math.max(qy, 0), out = Math.sqrt(ox * ox + oy * oy), sdf = out + Math.min(Math.max(qx, qy), 0) - r, nx, ny;
    if (qx > 0 && qy > 0) { nx = (px < 0 ? -1 : 1) * ox / (out || 1); ny = (py < 0 ? -1 : 1) * oy / (out || 1); }
    else if (qx > qy) { nx = px < 0 ? -1 : 1; ny = 0; } else { nx = 0; ny = py < 0 ? -1 : 1; }
    return { n: -sdf, nx: nx, ny: ny };
  }

  /* Scale for a shape of this size: the studio is tuned for ~100 px tall shapes. Smaller UI glass shrinks thickness and bend with it. */
  function scaleFor(w, h) { return clamp(Math.min(w, h) / 100, 0.25, 1); }
  /* max bend in px at the very edge for a shape: 0.05 * 1414 * edgeFactor(0) = 70.7 * ~0.98 */
  function bendPx(k, o) { return 1414.2 * o.distance * k; }

  function dispMap(w, h, r, o) {
    o = opt(o); var k = scaleFor(w, h), T = o.thickness * k, B = bendPx(k, o), S = Math.max(2, Math.ceil(B * 2.1));
    var c = document.createElement('canvas'); c.width = w; c.height = h; var g = c.getContext('2d'); if (!g) return null;
    var img = g.createImageData(w, h), d = img.data, i = 0, x, y;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++, i += 4) {
      var f = field(w, h, r, x + .5, y + .5), dx = 0, dy = 0;
      if (f.n >= 0 && f.n < T) { var e = profile(f.n, T, o.index) * B / S; dx = -f.nx * e; dy = -f.ny * e; }
      d[i] = Math.round(127.5 + 255 * dx); d[i + 1] = Math.round(127.5 + 255 * dy); d[i + 2] = 128; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return { url: c.toDataURL('image/png'), scale: S, bezel: T, bend: B,
      /* per colour channel scale: the studio offsets R, G, B by (1 - (N-1)*dispersion) with N = 0.98 / 1 / 1.02 */
      channels: { r: S * (1 + 0.02 * o.dispersion), g: S, b: S * (1 - 0.02 * o.dispersion) } };
  }

  /* RGBA rim overlay (premultiplied by the browser). s = pixels per CSS px. Light = white, dark edge = black. */
  function rimPixels(w, h, r, s, o, out) {
    o = opt(o); var W = Math.round(w * s), H = Math.round(h * s), d = out || new Uint8ClampedArray(W * H * 4), x, y, i = 0, band = Math.max(o.glareRange, o.fresnelRange) / 9 / (o.rimScale || 1) + 1;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++, i += 4) {
      var f = field(w, h, r, (x + .5) / s, (y + .5) / s), n = f.n, a = 0, dark = 0;
      if (n >= 0 && n < band + o.darkWidth) {
        var th = Math.atan2(-f.ny, f.nx); if (th < 0) th += 2 * PI;                    /* y up, like the shader */
        var p = rimParts(n, th, o); a = 1 - (1 - p.f) * (1 - p.g);
        if (n < o.darkWidth && o.darkFactor > 0) {                                      /* dark edge: 1px, away from the highlight (double-angle phase) */
          var sig = Math.cos(2 * th + 2 * o.glareAngle), prog = Math.acos(clamp(sig, -1, 1)) / PI, cov = o.darkRange, fade = cov * o.darkFade;
          var t = clamp((prog - Math.max(cov - fade, 0)) / Math.max(cov - Math.max(cov - fade, 0), 1e-5), 0, 1);
          dark = o.darkFactor * (1 - t * t * (3 - 2 * t));
        }
      }
      var edge = clamp(n * s + 0.5, 0, 1);                                              /* anti-aliased silhouette */
      var al = clamp(a, 0, 1) * edge, dk = dark * edge * (1 - al);
      if (dk > al) { d[i] = d[i + 1] = d[i + 2] = 0; d[i + 3] = Math.round(255 * dk); } else { d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(255 * al); }
    }
    return d;
  }
  function rimCanvas(w, h, r, s, o) {
    var c = document.createElement('canvas'), W = Math.round(w * s), H = Math.round(h * s); c.width = W; c.height = H;
    var g = c.getContext('2d'); if (!g) return null; var img = g.createImageData(W, H); rimPixels(w, h, r, s, o, img.data); g.putImageData(img, 0, 0); return c;
  }
  var urlCache = {}, urlKeys = [];
  /* cached PNG of a rim overlay; the same size+radius is drawn once for the whole app */
  function rimURL(w, h, r, s, o, key) {
    key = key || [w, h, r, s].join('|'); if (urlCache[key]) return urlCache[key];
    var c = rimCanvas(w, h, r, s, o); if (!c) return null; var u; try { u = c.toDataURL('image/png'); } catch (_) { return null; }
    urlCache[key] = u; urlKeys.push(key); if (urlKeys.length > 80) delete urlCache[urlKeys.shift()]; return u;
  }
  return { rimURL: rimURL, DEF: DEF, opt: opt, profile: profile, geo: geo, rimParts: rimParts, rimAlpha: rimAlpha, field: field, scaleFor: scaleFor, bendPx: bendPx, dispMap: dispMap, rimPixels: rimPixels, rimCanvas: rimCanvas };
});
