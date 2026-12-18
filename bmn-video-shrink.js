/* bmn-video-shrink.js: make big phone videos small before they are uploaded (storage and data friendly, no visible blur).
 *
 * Why: a 4K clip from a phone is 100 MB or more; a 1080p / 720p copy looks the same on a phone screen at a tenth of the size, uploads faster, uses far less
 * of the storage bucket and plays without stutter on weaker phones (this is what TikTok-style apps do on their servers; here it is done on the device).
 *
 * What it does (only when needed):
 *   - reads the clip's real size and bit rate; a clip that is already small (<= 1920 px on its long side and a modest bit rate, or under ~6 MB) is left alone;
 *   - otherwise plays it once into a canvas at <= 1920 px (never enlarged, aspect ratio kept, sharp scaling) and records that with the browser's own encoder at a
 *     bit rate chosen for the size (about 4.5 Mbit/s for 1080p, 2.5 for 720p), with the original sound;
 *   - the result replaces the original only if it is clearly smaller and its running time matches; ANY problem (no encoder, no sound route, a timeout, cancel,
 *     the tab hidden) silently keeps the original file, so an upload is never worse than before.
 * It runs in real time (a 30 s clip takes about 30 s) and reports progress. Nothing leaves the device here; the normal upload path sends the result.
 *
 * API: BMNVideoShrink.shrink(file, { onProgress(0..1), cancelled() }) -> Promise<File>   (resolves with the original File when nothing was gained)
 *      BMNVideoShrink.plan(file) -> Promise<{ need, w, h, d, bps, reason }>              (what it would do; no encoding)
 *      BMNVideoShrink.stats                                                               (last result, for support)
 * Real-time re-encoding is browser dependent: tested in Chromium; real iPhone Safari behaviour must be checked on a device. */
(function () {
  'use strict';
  var W = window, D = document;
  if (W.BMNVideoShrink) return;
  var MAX_SIDE = 1920, SKIP_BYTES = 6 * 1024 * 1024, HIGH_BPS = 14e6, MAX_SECONDS = 180, FPS = 30;
  var stats = { last: null };

  function even(n) { n = Math.max(2, Math.round(n)); return n % 2 ? n - 1 : n; }
  function pickType() {
    var list = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    try { for (var i = 0; i < list.length; i++) if (W.MediaRecorder && MediaRecorder.isTypeSupported(list[i])) return list[i]; } catch (_) { }
    return '';
  }
  function probe(file) {
    return new Promise(function (res) {
      var url = URL.createObjectURL(file), v = D.createElement('video'), done = false, t;
      function fin(r) { if (done) return; done = true; clearTimeout(t); if (!r) { try { URL.revokeObjectURL(url); } catch (_) { } } res(r); }
      t = setTimeout(function () { fin(null); }, 9000);
      v.preload = 'metadata'; v.muted = true; v.playsInline = true; v.setAttribute('playsinline', '');
      v.onloadedmetadata = function () { fin({ url: url, v: v, w: v.videoWidth, h: v.videoHeight, d: v.duration }); };
      v.onerror = function () { fin(null); };
      v.src = url;
    });
  }
  function decide(file, i) {
    if (!i || !i.w || !i.h || !isFinite(i.d) || i.d <= 0) return { need: false, reason: 'unreadable' };
    var side = Math.max(i.w, i.h), bits = file.size * 8 / i.d;
    var scale = Math.min(1, MAX_SIDE / side), tw = even(i.w * scale), th = even(i.h * scale);
    var bps = Math.round(Math.min(6e6, Math.max(2.2e6, tw * th * FPS * 0.075)));
    var need = file.size > SKIP_BYTES && (side > MAX_SIDE * 1.02 || bits > HIGH_BPS) && bits > bps * 1.4;
    var reason = !need ? (file.size <= SKIP_BYTES ? 'already small' : 'already efficient') : (i.d > MAX_SECONDS ? 'too long to do on the phone' : 'ok');
    if (need && i.d > MAX_SECONDS) need = false;
    return { need: need, w: i.w, h: i.h, d: i.d, tw: tw, th: th, bps: bps, srcBps: Math.round(bits), reason: reason };
  }
  function plan(file) {
    if (!file || !/^video\//.test(file.type || '') && !/\.(mp4|mov|m4v|webm)$/i.test(file.name || '')) return Promise.resolve({ need: false, reason: 'not a video' });
    return probe(file).then(function (i) { var p = decide(file, i); if (i) { try { URL.revokeObjectURL(i.url); } catch (_) { } } return p; });
  }

  function encode(file, info, p, opt) {
    return new Promise(function (resolve, reject) {
      var type = pickType(); if (!type || !W.MediaRecorder) return reject(new Error('no encoder'));
      var v = info.v; v.__bmnKeep = true; var cv = D.createElement('canvas'), ctx = cv.getContext('2d', { alpha: false });
      cv.width = p.tw; cv.height = p.th;
      if (!ctx || !cv.captureStream) return reject(new Error('no canvas capture'));
      var AC = W.AudioContext || W.webkitAudioContext, ac = null, dest = null, src = null;
      var stream = cv.captureStream(FPS), chunks = [], rec, raf = 0, started = 0, ended = false, dead = false, watch = 0;
      function cleanup() {
        dead = true; cancelAnimationFrame(raf); clearInterval(watch);
        try { v.pause(); } catch (_) { } try { src && src.disconnect(); } catch (_) { } try { ac && ac.close(); } catch (_) { }
        try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) { }
        try { URL.revokeObjectURL(info.url); } catch (_) { } v.removeAttribute('src'); try { v.load(); } catch (_) { }
      }
      function fail(e) { if (dead) return; try { rec && rec.state !== 'inactive' && rec.stop(); } catch (_) { } cleanup(); reject(e instanceof Error ? e : new Error(String(e))); }
      // sound: route the clip through the audio graph into the recording (nothing is played aloud)
      var needSound = true;
      try {
        if (AC) {
          ac = new AC(); dest = ac.createMediaStreamDestination(); v.muted = false; v.volume = 1;
          src = ac.createMediaElementSource(v); src.connect(dest);
          dest.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
        } else needSound = false;
      } catch (_) { needSound = false; ac = null; }
      var begin = function () {
        if (ac && ac.state === 'suspended') { try { ac.resume(); } catch (_) { } }
        var opts = { videoBitsPerSecond: p.bps, audioBitsPerSecond: 128000 }; if (type) opts.mimeType = type;
        try { rec = new MediaRecorder(stream, opts); } catch (e) { return fail(e); }
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onerror = function (e) { fail(e.error || new Error('recorder error')); };
        rec.onstop = function () {
          if (dead) return; var secs = (Date.now() - started) / 1000; cleanup();
          if (!ended) return reject(new Error('stopped early'));
          resolve({ blob: new Blob(chunks, { type: (rec.mimeType || type || 'video/webm').split(';')[0] }), secs: secs });
        };
        v.onended = function () { ended = true; try { rec.state !== 'inactive' && rec.stop(); } catch (_) { } };
        v.onerror = function () { fail(new Error('decode error')); };
        var draw = function () {
          if (dead) return; raf = requestAnimationFrame(draw);
          try { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(v, 0, 0, cv.width, cv.height); } catch (_) { }
          if (opt.onProgress && v.duration) { try { opt.onProgress(Math.min(.99, v.currentTime / v.duration)); } catch (_) { } }
        };
        v.currentTime = 0;
        var pr; try { pr = v.play(); } catch (e) { return fail(e); }
        Promise.resolve(pr).then(function () {
          // a suspended audio graph would freeze the clip: wait for it (at most 1 s), and keep the original rather than lose the sound
          if (!(needSound && ac && ac.state !== 'running')) return;
          return Promise.race([ac.resume(), new Promise(function (r) { setTimeout(r, 1000); })]);
        }).then(function () {
          if (needSound && ac && ac.state !== 'running') return fail(new Error('sound route blocked'));
          started = Date.now(); rec.start(1000); draw();
          watch = setInterval(function () {
            if (dead) return;
            if ((opt.cancelled && opt.cancelled()) || D.hidden) return fail(new Error(D.hidden ? 'page hidden' : 'cancelled'));
            if (Date.now() - started > (v.duration * 1000) * 1.8 + 8000) fail(new Error('too slow'));
          }, 500);
        }, fail);
      };
      begin();
    });
  }

  function shrink(file, opt) {
    opt = opt || {};
    var t0 = Date.now(), res = { from: file && file.size, to: null, kept: 'original', reason: '' };
    function keep(why) { res.reason = why; res.ms = Date.now() - t0; stats.last = res; return file; }
    if (!file || typeof file !== 'object') return Promise.resolve(file);
    if (!/^video\//.test(file.type || '') && !/\.(mp4|mov|m4v|webm)$/i.test(file.name || '')) return Promise.resolve(keep('not a video'));
    if (!W.MediaRecorder || !D.createElement('canvas').captureStream) return Promise.resolve(keep('browser cannot re-encode'));
    return probe(file).then(function (info) {
      var p = decide(file, info); res.plan = p;
      if (!p.need) { if (info) { try { URL.revokeObjectURL(info.url); } catch (_) { } } return keep(p.reason); }
      return encode(file, info, p, opt).then(function (out) {
        var okTime = out.secs >= p.d * 0.9 && out.secs <= p.d * 1.35 + 3;
        if (!okTime) return keep('running time did not match');
        if (!out.blob.size || out.blob.size > file.size * 0.85) return keep('not clearly smaller');
        var ext = /mp4/.test(out.blob.type) ? 'mp4' : 'webm', base = String(file.name || 'video').replace(/\.[a-z0-9]+$/i, '');
        var f = new File([out.blob], base + '-optimized.' + ext, { type: out.blob.type, lastModified: Date.now() });
        res.to = f.size; res.kept = 'optimized'; res.reason = 'ok'; res.ms = Date.now() - t0; stats.last = res;
        try { opt.onProgress && opt.onProgress(1); } catch (_) { }
        return f;
      });
    }).catch(function (e) { return keep(String(e && e.message || e)); });
  }

  W.BMNVideoShrink = { shrink: shrink, plan: plan, stats: stats, limits: { maxSide: MAX_SIDE, skipBytes: SKIP_BYTES } };
})();
