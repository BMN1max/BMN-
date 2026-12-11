/* BMN profile cover photo: choose, position, preview, save, change, remove.
 *
 * Mounted into the existing "Edit profile" sheet by window.bmnEditOpened (index.html) via window.bmnCoverMount(form).
 * Storage and records are the existing ones: the picture goes to the private "community-media" bucket under
 * <user id>/covers/, exactly like avatars (<user id>/avatars/), and the object path is stored in profiles.cover_url.
 * Only the signed-in user's own row and own storage folder can be written (existing RLS); nothing is written for anyone else.
 * The column profiles.cover_url comes from the proposed migration supabase/migrations/proposed/P1_profile_cover.sql. Until it is
 * applied the sheet says so instead of offering an upload that cannot be saved.
 * No image is ever stored in the database, only the path.
 */
(function () {
  'use strict';
  var W = window, D = document;
  var RATIO = 16 / 7, OUT_W = 1280, OUT_H = 560, MAX_BYTES = 15 * 1048576, SRC_MAX = 2400;
  var ST = null;                       // per-open state of the crop session

  var API = function () { return W.__bmnProfileApi || null; };
  var me = function () { var a = API(); return a ? a.uid() : null; };
  var profile = function () { var id = me(); return id ? ((W.bmnProfiles || {})[id] || {}) : {}; };
  var hasColumn = function () { return 'cover_url' in profile(); };
  var isUrl = function (s) { return /^(https?:|blob:|data:)/i.test(String(s || '')); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var rm = function (e) { if (e && e.parentNode) e.parentNode.removeChild(e); };
  var isMissingColumn = function (err) { var m = String(err && (err.message || err.details) || ''), c = String(err && err.code || ''); return /cover_url/i.test(m) && /(column|schema cache)/i.test(m) || c === '42703' || c === 'PGRST204'; };

  function css() {
    if (D.getElementById('bmnCoverCss')) return;
    var s = D.createElement('style'); s.id = 'bmnCoverCss';
    s.textContent = [
      '.bmn-cv{display:flex;flex-direction:column;gap:10px;margin:0 0 14px}',
      '.bmn-cv h4{margin:0;font-size:12.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;opacity:.7}',
      '.bmn-cv-view{position:relative;width:100%;aspect-ratio:16/7;border-radius:18px;overflow:hidden;background:linear-gradient(135deg,rgba(96,165,250,.55),rgba(167,139,250,.55)),#10131d;border:1px solid rgba(255,255,255,.16);touch-action:pan-y;user-select:none;-webkit-user-select:none}',
      '.bmn-cv-view.crop{touch-action:none;cursor:grab}.bmn-cv-view.crop:active{cursor:grabbing}',
      '.bmn-cv-view img,.bmn-cv-view canvas{position:absolute;inset:0;width:100%;height:100%;display:block}',
      '.bmn-cv-view img{object-fit:cover}',
      '.bmn-cv-empty{position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:12px;font-size:13px;font-weight:600;color:rgba(255,255,255,.85)}',
      '.bmn-cv-hint{position:absolute;left:50%;bottom:8px;transform:translateX(-50%);padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;color:#fff;background:rgba(0,0,0,.5);pointer-events:none}',
      '.bmn-cv-busy{position:absolute;inset:0;display:grid;place-items:center;background:rgba(8,10,18,.55);color:#fff;font-weight:650;font-size:14px}',
      '.bmn-cv-zoom{display:flex;align-items:center;gap:10px;font-size:12.5px;opacity:.9}.bmn-cv-zoom input{flex:1;min-width:0;accent-color:#58aaff}',
      '.bmn-cv-act{display:flex;flex-wrap:wrap;gap:8px}',
      '.bmn-cv-act button{min-height:44px;padding:0 16px;border-radius:22px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.1);color:inherit;font:inherit;font-weight:650;touch-action:manipulation}',
      '.bmn-cv-act button.pri{background:linear-gradient(135deg,#58aaff,#8e6bff);border-color:rgba(255,255,255,.3);color:#fff}',
      '.bmn-cv-act button.danger{color:#ff7a8a}.bmn-cv-act button[disabled]{opacity:.5}',
      '.bmn-cv-note{font-size:12.5px;line-height:1.4;opacity:.72}',
      'html[data-bmn-theme="light"] .bmn-cv-view{border-color:rgba(0,0,0,.12)}',
      'html[data-bmn-theme="light"] .bmn-cv-act button{border-color:rgba(0,0,0,.14);background:rgba(0,0,0,.05)}',
      'html[data-bmn-theme="light"] .bmn-cv-act button.pri{color:#fff}'
    ].join('\n');
    D.head.appendChild(s);
  }

  /* ------------------------------------------------------------------ crop session */
  function drawTo(ctx, cw, ch) {          // the one drawing routine for both the preview and the exported file
    var z = ST; ctx.clearRect(0, 0, cw, ch);
    var f = cw / z.fw;                    // preview px -> output px factor
    ctx.drawImage(z.src, 0, 0, z.src.width, z.src.height, z.ox * f, z.oy * f, z.src.width * z.s * f, z.src.height * z.s * f);
  }
  function limits() { var z = ST; return { minx: Math.min(0, z.fw - z.src.width * z.s), miny: Math.min(0, z.fh - z.src.height * z.s) }; }
  function place(zoom, cx, cy) {          // zoom around a focus point given in frame pixels
    var z = ST, old = z.s; z.zoom = zoom; z.s = z.s0 * zoom;
    var ix = (cx - z.ox) / old, iy = (cy - z.oy) / old;   // image coordinate under the focus point
    z.ox = cx - ix * z.s; z.oy = cy - iy * z.s; var l = limits(); z.ox = clamp(z.ox, l.minx, 0); z.oy = clamp(z.oy, l.miny, 0);
  }
  function paint() { if (!ST) return; var cv = ST.cv; if (cv.width !== ST.pw) { cv.width = ST.pw; cv.height = ST.ph; } drawTo(cv.getContext('2d'), cv.width, cv.height); }

  async function decode(file) {
    var bmp = null;
    try { if (W.createImageBitmap) bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) { bmp = null; }
    if (!bmp) {
      bmp = await new Promise(function (res, rej) { var u = URL.createObjectURL(file), im = new Image(); im.onload = function () { URL.revokeObjectURL(u); res(im); }; im.onerror = function () { URL.revokeObjectURL(u); rej(new Error('That file could not be opened as a picture.')); }; im.src = u; });
    }
    var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight; if (!w || !h) throw new Error('That picture is empty.');
    var k = Math.min(1, SRC_MAX / Math.max(w, h)), c = D.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); try { if (bmp.close) bmp.close(); } catch (_) { }
    return c;
  }

  /* ------------------------------------------------------------------ UI */
  function mount(form) {
    if (!form) return; css(); var host = form.querySelector('.bmn-cv'), api = API();
    if (!host) { host = D.createElement('div'); host.className = 'bmn-cv'; form.insertBefore(host, form.firstChild); }
    host.__cvLocked = false;
    cancelCrop(host, true); paintIdle(host);
  }

  function paintIdle(host) {
    host.__cvLocked = false;
    var p = profile(), api = API(), has = hasColumn(), url = isUrl(p.cover_display_url) ? p.cover_display_url : '', owned = !!(p.cover_url);
    host.innerHTML = '<h4>Cover photo</h4><div class="bmn-cv-view" data-view>' + (url ? '<img alt="Your cover photo" decoding="async" src="' + url.replace(/"/g, '&quot;') + '">' : '<div class="bmn-cv-empty">' + (has ? 'No cover photo yet. Your profile shows a generated cover.' : 'Cover photos are not switched on yet.') + '</div>') + '</div>'
      + (has ? '<div class="bmn-cv-act"><button type="button" class="pri" data-cv="pick">' + (owned ? 'Change cover' : 'Add cover photo') + '</button>' + (owned ? '<button type="button" class="danger" data-cv="remove">Remove</button>' : '') + '</div>'
        : '')
      + '<div class="bmn-cv-note" data-note>' + (has ? 'Shown across the top of your profile. You choose the part of the picture that is shown before anything is saved.' : 'Saving a cover needs a one-time database update (profiles.cover_url, migration P1). Nothing is lost; your photo and details are unchanged.') + '</div>'
      + '<input type="file" accept="image/*" hidden data-cv-file>';
    host.onclick = function (e) { var b = e.target.closest('[data-cv]'); if (!b || host.__cvLocked) return; var k = b.dataset.cv; if (k === 'pick') host.querySelector('[data-cv-file]').click(); else if (k === 'remove') removeCover(host, b); };
    var inp = host.querySelector('[data-cv-file]'); if (inp) inp.onchange = function () { var f = inp.files && inp.files[0]; inp.value = ''; if (f) startCrop(host, f); };
  }

  async function startCrop(host, file) {
    var api = API(), note = function (t, bad) { var n = host.querySelector('[data-note]'); if (n) { n.textContent = t; n.style.color = bad ? '#ff7a8a' : ''; n.style.opacity = bad ? 1 : ''; } };
    if (!api || !me()) { try { W.requestCommunityAuth && W.requestCommunityAuth('profile'); } catch (_) { } return; }
    if (!/^image\//.test(file.type || '')) { note('Choose a picture (JPEG, PNG, WebP or HEIC).', true); return; }
    if (file.size > MAX_BYTES) { note('Choose a picture under 15 MB.', true); return; }
    note('Opening picture…');
    var src; try { src = await decode(file); } catch (e) { note(e && e.message || 'That picture could not be opened.', true); return; }
    var view = host.querySelector('[data-view]'); view.classList.add('crop'); view.innerHTML = '<canvas aria-label="Cover preview. Drag to reposition."></canvas><div class="bmn-cv-hint">Drag to reposition</div>';
    var rect = view.getBoundingClientRect(), fw = Math.max(1, rect.width), fh = fw / RATIO, dpr = Math.min(2, W.devicePixelRatio || 1);
    ST = { host: host, view: view, cv: view.querySelector('canvas'), src: src, fw: fw, fh: fh, pw: Math.round(fw * dpr), ph: Math.round(fh * dpr), s0: Math.max(fw / src.width, fh / src.height), zoom: 1, s: 0, ox: 0, oy: 0, drag: null };
    ST.s = ST.s0; ST.ox = (fw - src.width * ST.s) / 2; ST.oy = (fh - src.height * ST.s) / 2; paint();
    host.querySelector('.bmn-cv-act') && rm(host.querySelector('.bmn-cv-act'));
    var z = D.createElement('div'); z.className = 'bmn-cv-zoom'; z.innerHTML = '<span>Zoom</span><input type="range" min="1" max="3" step="0.01" value="1" aria-label="Zoom cover photo" data-cv-zoom>'; view.after(z);
    var act = D.createElement('div'); act.className = 'bmn-cv-act'; act.innerHTML = '<button type="button" data-cv="cancel">Cancel</button><button type="button" class="pri" data-cv="save">Use this cover</button>'; z.after(act);
    note('This is exactly how it will be cropped on your profile. Drag the picture, or use Zoom.');
    z.querySelector('input').oninput = function (e) { place(parseFloat(e.target.value) || 1, ST.fw / 2, ST.fh / 2); paint(); };
    var cv = ST.cv;
    cv.onpointerdown = function (e) { if (!ST || ST.busy) return; ST.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: ST.ox, oy: ST.oy }; try { cv.setPointerCapture(e.pointerId); } catch (_) { } e.preventDefault(); };
    cv.onpointermove = function (e) { var d = ST && ST.drag; if (!d || e.pointerId !== d.id) return; var l = limits(); ST.ox = clamp(d.ox + e.clientX - d.x, l.minx, 0); ST.oy = clamp(d.oy + e.clientY - d.y, l.miny, 0); paint(); };
    var end = function (e) { if (ST && ST.drag && e.pointerId === ST.drag.id) ST.drag = null; };
    cv.onpointerup = end; cv.onpointercancel = end;
    host.onclick = function (e) { var b = e.target.closest('[data-cv]'); if (!b) return; if (b.dataset.cv === 'cancel') { if (ST && ST.busy) return; cancelCrop(host); paintIdle(host); } else if (b.dataset.cv === 'save') saveCover(host); };
  }

  function cancelCrop(host, quiet) { if (ST && (!host || ST.host === host)) { ST = null; } }

  async function saveCover(host) {
    var api = API(), z = ST; if (!api || !z || z.busy) return; var id = me(), c = api.sbc();
    var note = function (t, bad) { var n = host.querySelector('[data-note]'); if (n) { n.textContent = t; n.style.color = bad ? '#ff7a8a' : ''; n.style.opacity = bad ? 1 : ''; } };
    if (!c || !id) { try { W.requestCommunityAuth && W.requestCommunityAuth('profile'); } catch (_) { } return; }
    z.busy = true; host.__cvLocked = true; host.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
    var busy = D.createElement('div'); busy.className = 'bmn-cv-busy'; busy.textContent = 'Saving cover…'; z.view.appendChild(busy);
    var path = '', uploaded = false;
    try {
      var out = D.createElement('canvas'); out.width = OUT_W; out.height = OUT_H; drawTo(out.getContext('2d'), OUT_W, OUT_H);
      var blob = await new Promise(function (res, rej) { out.toBlob(function (b) { b ? res(b) : rej(new Error('The picture could not be prepared.')); }, 'image/jpeg', 0.86); });
      path = id + '/covers/' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.jpg';
      var up = await c.storage.from(api.BUCKET).upload(path, blob, { cacheControl: '2592000', upsert: false, contentType: 'image/jpeg' }); if (up.error) throw up.error; uploaded = true;
      var r = await c.from('profiles').update({ cover_url: path }).eq('id', id); if (r.error) throw r.error;
      var queued = !!(r && r.queued);   // the app's offline queue accepted the write: it will be sent when the connection is back
      var prof = (W.bmnProfiles || (W.bmnProfiles = {}))[id] || { id: id }, old = prof.cover_url;
      prof.cover_url = path; prof.cover_display_url = await api.signedUrl(path); W.bmnProfiles[id] = prof;
      if (!queued && old && old !== path && String(old).indexOf(id + '/covers/') === 0) { try { await c.storage.from(api.BUCKET).remove([old]); } catch (_) { } }   // keep the old file until the change is really saved
      ST = null; paintIdle(host); afterChange();
      if (queued) { var n2 = host.querySelector('[data-note]'); if (n2) n2.textContent = 'You are offline. Your cover will finish saving when the connection returns.'; api.toast('Cover will save when you are back online', 'check'); } else api.toast('Cover updated', 'check');
    } catch (e) {
      if (uploaded) { try { await c.storage.from(api.BUCKET).remove([path]); } catch (_) { } }
      z.busy = false; host.__cvLocked = false; busy.remove(); host.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
      if (isMissingColumn(e)) note('Cover photos need a one-time database update (profiles.cover_url). Your picture was not saved.', true);
      else note('Cover not saved: ' + (e && e.message || 'check your connection and try again.'), true);
    }
  }

  async function removeCover(host, btn) {
    var api = API(), id = me(), c = api && api.sbc(); if (!api || !c || !id) return;
    if (!btn.__armed) { btn.__armed = true; var t0 = btn.textContent; btn.textContent = 'Tap again to remove'; setTimeout(function () { btn.__armed = false; btn.textContent = t0; }, 3500); return; }
    host.__cvLocked = true; host.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
    try {
      var prof = (W.bmnProfiles || {})[id] || {}, old = prof.cover_url;
      var r = await c.from('profiles').update({ cover_url: null }).eq('id', id); if (r.error) throw r.error;
      prof.cover_url = null; prof.cover_display_url = ''; W.bmnProfiles[id] = prof;
      if (!r.queued && old && String(old).indexOf(id + '/covers/') === 0) { try { await c.storage.from(api.BUCKET).remove([old]); } catch (_) { } }
      host.__cvLocked = false; paintIdle(host); afterChange(); api.toast('Cover removed', 'check');
    } catch (e) {
      host.__cvLocked = false; paintIdle(host); var n = host.querySelector('[data-note]'); if (n) { n.textContent = 'Cover not removed: ' + (e && e.message || 'try again.'); n.style.color = '#ff7a8a'; n.style.opacity = 1; }
    }
  }

  function afterChange() { try { W.LGTT && W.LGTT.refreshProfile && W.LGTT.refreshProfile(); } catch (_) { } try { W.bmnSyncLGTTRealData && W.bmnSyncLGTTRealData(); } catch (_) { } }

  W.bmnCoverMount = mount;
  W.bmnCover = { mount: mount, state: function () { return ST ? { crop: true, zoom: ST.zoom, ox: ST.ox, oy: ST.oy, fw: ST.fw, fh: ST.fh } : { crop: false }; } };
})();
