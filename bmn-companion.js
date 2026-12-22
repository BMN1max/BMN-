/* BMN AI Companion: the member-facing screen for /api/companion (Render API).
   - Entry point: a pinned "AI Companion" row at the top of Messages (Inbox). Public API: window.BMNCompanion = { open, close }.
   - Real data only. Every reply on screen came from the API (`ai: true`) and is labelled as AI. Nothing is mocked; if the API says the
     Companion is off, not set up, or unreachable, the screen says exactly that and shows no composer.
   - Auth: the member's Supabase access token (Authorization: Bearer). Signed-out visitors see a sign-in message and no request is sent.
   - Views inside one screen: chat, history (all chats + delete), settings (companion preferences, saved on the server).
   - Light by design: solid backgrounds, glass only on four small floating controls, no animation beyond one fade, nothing runs until opened.
   Loaded with `defer`; does nothing until the member opens it. Text from the API is only ever inserted with textContent. */
(function () {
  'use strict';
  if (window.BMNCompanion) return;
  var D = document;
  var API = function () { return String(window.BMN_API_BASE_URL || window.BMN_R2_API_URL || 'https://bmn-r2-api-2026.onrender.com').replace(/\/+$/, '') + '/api/companion'; };
  var safe = function (fn, d) { try { return fn(); } catch (_) { return d; } };
  var $ = function (s, r) { return (r || D).querySelector(s); };

  var REL = [
    ['everyday_companion', 'Everyday companion', 'Warm and easygoing'], ['best_friend', 'Best friend', 'Familiar, teasing, loyal'],
    ['close_friend', 'Close friend', 'Relaxed and supportive'], ['study_partner', 'Study partner', 'Explains, quizzes, motivates'],
    ['personal_assistant', 'Personal assistant', 'Organised and practical'], ['creative_partner', 'Creative partner', 'Ideas, writing, editing'],
    ['professional_adviser', 'Professional adviser', 'Clear and measured']
  ];
  var ROMANTIC = [['girlfriend_style', 'Girlfriend-style (fictional)', 'Affectionate, PG'], ['boyfriend_style', 'Boyfriend-style (fictional)', 'Affectionate, PG']];
  var TRAITS = ['funny', 'intelligent', 'calm', 'supportive', 'sarcastic', 'energetic', 'professional', 'romantic'];
  var PLAY = ['Serious', 'Light', 'Playful', 'Very playful'], AFF = ['Reserved', 'Friendly', 'Warm', 'Very affectionate'];
  var DEFAULT_PERSONA = { companion_name: 'BMN Companion', user_name: '', relationship: 'everyday_companion', traits: [], playfulness: 1, affection: 1, language: '', custom_notes: '' };

  var S = {
    built: false, open: false, view: 'chat', token: null, shellWasHidden: false,
    status: null, statusAt: 0, statusErr: null, loadingStatus: false,
    persona: null, romanticAvailable: false,
    convs: [], convsMore: false, convsLoaded: false, convsErr: null,
    cid: null, title: '', msgs: [], hasMoreMsgs: false, loadingMsgs: false,
    sending: false, draft: '', err: null, pending: null, drafts: {}
  };
  var R = {};

  /* ---------------------------------------------------------------- api */
  function session() {
    var c = window.bmnSupabase;
    if (!c || !c.auth) return Promise.resolve(window.bmnSession || null);
    return c.auth.getSession().then(function (r) { return (r && r.data && r.data.session) || window.bmnSession || null; }, function () { return window.bmnSession || null; });
  }
  function api(method, path, body) {
    return session().then(function (s) {
      var tok = s && s.access_token;
      if (!tok) { var e = new Error('Sign in to use the companion.'); e.code = 'signed_out'; throw e; }
      var ctl = typeof AbortController === 'function' ? new AbortController() : null;
      var t = setTimeout(function () { ctl && ctl.abort(); }, 45000);
      var opt = { method: method, headers: { Authorization: 'Bearer ' + tok }, signal: ctl ? ctl.signal : undefined, cache: 'no-store' };
      if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
      return fetch(API() + path, opt).then(function (res) {
        clearTimeout(t);
        return res.json().catch(function () { return {}; }).then(function (j) {
          if (res.ok) return j;
          var e = new Error((j && j.message) || 'Something went wrong. Please try again.');
          e.code = (j && j.error) || 'http_' + res.status; e.status = res.status; e.retryAfter = j && j.retry_after; e.body = j; throw e;
        });
      }, function (err) {
        clearTimeout(t);
        var e = new Error(err && err.name === 'AbortError' ? 'The companion took too long to answer. Please try again.' : 'Could not reach BMN. Check your connection and try again.');
        e.code = err && err.name === 'AbortError' ? 'timeout' : 'network'; throw e;
      });
    });
  }

  /* ---------------------------------------------------------------- tiny DOM helpers */
  function el(tag, cls, text, attrs) {
    var n = D.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text;
    if (attrs) for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }
  function btn(cls, label, text) { var b = el('button', cls, text || null, { type: 'button', 'aria-label': label }); return b; }
  var IC = {
    back: '<path d="M15 5l-7 7 7 7"/>', hist: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    send: '<path d="M12 19V5M5 12l7-7 7 7"/>', spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>', trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'
  };
  function icon(name, size) {
    var s = D.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size || 22); s.setAttribute('height', size || 22); s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = IC[name]; return s;
  }
  function ago(t) {
    var m = Math.max(0, (Date.now() - new Date(t).getTime()) / 60000);
    if (!isFinite(m)) return ''; if (m < 1) return 'now'; if (m < 60) return Math.floor(m) + 'm'; if (m < 1440) return Math.floor(m / 60) + 'h';
    if (m < 10080) return Math.floor(m / 1440) + 'd'; return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  function companionName() { return (S.persona && S.persona.companion_name) || DEFAULT_PERSONA.companion_name; }

  /* ---------------------------------------------------------------- theme (follows the Messages screen setting) */
  function theme() {
    var m = $('#bmnMsg'); var t = m && m.dataset.bmTheme;
    if (t === 'light' || t === 'dark') return t;
    var h = D.documentElement.getAttribute('data-bmn-theme'); if (h === 'light' || h === 'dark') return h;
    if (D.body && D.body.classList.contains('light')) return 'light';
    return safe(function () { return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; }, 'dark');
  }
  function applyTheme() { if (R.root) { R.root.dataset.bcTheme = theme(); var m = $('#bmnMsg'); R.root.dataset.bcAccent = (m && m.dataset.bmAccent) || 'bmn'; } }

  /* ---------------------------------------------------------------- build */
  function build() {
    if (S.built) return; S.built = true;
    var root = el('section', null, null, { id: 'bmnCompanion', 'aria-label': 'AI Companion', 'data-view': 'chat' });
    if (window.__bmnGlassTier === 'lite') root.classList.add('bc-lite');
    // header
    var bar = el('div', 'bc-bar', null, { role: 'banner' });
    R.back = btn('bc-circle bc-glass', 'Back'); R.back.appendChild(icon('back'));
    R.titleBox = el('div', 'bc-title bc-glass'); R.h1 = el('h1', null, 'AI Companion'); R.sub = el('small', null, 'AI · not a person'); R.titleBox.append(R.h1, R.sub);
    R.hist = btn('bc-circle bc-glass', 'Chat history'); R.hist.appendChild(icon('hist'));
    R.newb = btn('bc-circle bc-glass bc-accent', 'New chat'); R.newb.appendChild(icon('plus'));
    R.gear = btn('bc-circle bc-glass', 'Companion settings'); R.gear.appendChild(icon('gear'));
    bar.append(R.back, R.titleBox, R.hist, R.gear, R.newb);
    // body panes
    R.body = el('div', 'bc-body');
    R.msgs = el('div', 'bc-msgs', null, { role: 'log', 'aria-live': 'polite', tabindex: '-1' });
    R.banner = el('div', 'bc-banner', null, { role: 'status', hidden: '' });
    R.form = el('form', 'bc-composer', null, { autocomplete: 'off' });
    R.count = el('div', 'bc-count', null, { hidden: '' });
    var row = el('div', 'bc-cbar'); R.inputWrap = el('div', 'bc-input bc-glass');
    R.input = el('textarea', null, null, { rows: '1', placeholder: 'Message your companion', 'aria-label': 'Message your companion', enterkeyhint: 'send' });
    R.inputWrap.appendChild(R.input);
    R.send = el('button', 'bc-circle bc-send', null, { type: 'submit', 'aria-label': 'Send message', disabled: '' }); R.send.appendChild(icon('send', 20));
    row.append(R.inputWrap, R.send); R.form.append(R.count, row);
    R.chatPane = el('div', 'bc-pane bc-chatpane'); R.chatPane.append(R.msgs, R.banner, R.form);
    R.histPane = el('div', 'bc-pane bc-histpane bc-scroll'); R.setPane = el('div', 'bc-pane bc-setpane bc-scroll');
    R.body.append(R.chatPane, R.histPane, R.setPane);
    R.sheet = el('div', 'bc-sheet', null, { hidden: '' });
    root.append(bar, R.body, R.sheet); R.root = root;

    R.back.addEventListener('click', onBack);
    R.hist.addEventListener('click', function () { show('history'); });
    R.gear.addEventListener('click', function () { show('settings'); });
    R.newb.addEventListener('click', newChat);
    R.form.addEventListener('submit', function (e) { e.preventDefault(); send(); });
    R.input.addEventListener('input', onInput);
    R.input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover:hover) and (pointer:fine)').matches) { e.preventDefault(); send(); } });
    R.msgs.addEventListener('scroll', function () { if (R.msgs.scrollTop < 40 && S.hasMoreMsgs && !S.loadingMsgs && S.cid) loadOlder(); }, { passive: true });
    window.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !S.open) return;
      e.stopPropagation(); e.preventDefault(); onBack();
    }, true);
    if (window.visualViewport) {
      var vv = window.visualViewport, upd = function () {
        var kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        root.style.setProperty('--bc-kb', kb > 80 ? kb + 'px' : '0px'); root.classList.toggle('kb', kb > 80);
        if (kb > 80 && S.open && S.view === 'chat') R.msgs.scrollTop = R.msgs.scrollHeight;
      };
      vv.addEventListener('resize', upd); vv.addEventListener('scroll', upd);
    }
    if (window.MutationObserver) {
      var mo = new MutationObserver(applyTheme);
      mo.observe(D.documentElement, { attributes: true, attributeFilter: ['data-bmn-theme', 'class'] });
      if (D.body) mo.observe(D.body, { attributes: true, attributeFilter: ['class'] });
    }
  }

  /* ---------------------------------------------------------------- open / close / views */
  function stage() { return D.getElementById('lgtt') || D.body; }
  function open() {
    build();
    var st = stage();
    S.shellWasHidden = !!(st && st.id === 'lgtt' && st.hidden);
    if (st && st.id === 'lgtt') st.hidden = false;
    if (R.root.parentNode !== st) st.appendChild(R.root);
    applyTheme(); R.root.classList.add('open'); S.open = true;
    st.classList && st.classList.add('bmn-chat-open'); D.body.classList.add('bmn-companion-open');
    safe(function () { window.LGTT && window.LGTT.resume && window.LGTT.resume(); });
    show('chat'); refreshStatus(false);
  }
  function close() {
    if (!R.root || !S.open) return;
    saveDraft(); S.open = false; R.root.classList.remove('open'); closeSheet();
    var st = stage(); st.classList && st.classList.remove('bmn-chat-open'); D.body.classList.remove('bmn-companion-open');
    if (st && st.id === 'lgtt' && S.shellWasHidden) st.hidden = true;
    safe(function () { window.LGTT && window.LGTT.resume && window.LGTT.resume(); });
  }
  function onBack() { if (!R.sheet.hidden) { closeSheet(); return; } if (S.view !== 'chat') show('chat'); else close(); }
  function show(v) {
    if (v === 'chat') saveDraftSoft(); S.view = v; R.root.dataset.view = v;
    R.back.setAttribute('aria-label', v === 'chat' ? 'Close companion' : 'Back to chat');
    R.h1.textContent = v === 'history' ? 'Chats' : v === 'settings' ? 'Companion settings' : (S.title || companionName());
    R.sub.textContent = v === 'chat' ? 'AI · not a person' : v === 'history' ? 'Your chats with the companion' : 'Saved to your account';
    R.newb.hidden = v === 'settings'; R.hist.hidden = v !== 'chat'; R.gear.hidden = v !== 'chat';
    if (v === 'history') renderHistory(); else if (v === 'settings') renderSettings(); else renderChat();
  }

  /* ---------------------------------------------------------------- status (is the companion on?) */
  function usable() { return !!(S.status && S.status.enabled && S.status.eligible === true && S.status.configured); }
  // The server checks the member's saved private BMN birthday on every request. This only shows the returned eligibility state.
  function ineligible() { return !!(S.status && S.status.enabled && S.status.eligible !== true); }
  var ADULTS_ONLY = ['Add your birthday to use BMN AI', 'Save your birthday in Settings → Account → Personal details. The general AI Companion is available to members aged 13 and older. Members under 18 get a strictly platonic experience.'];
  function refreshStatus(force) {
    if (S.loadingStatus) return Promise.resolve();
    if (!force && S.status && Date.now() - S.statusAt < 60000) { renderChat(); return Promise.resolve(); }
    S.loadingStatus = true; S.statusErr = null; renderChat();
    return api('GET', '/status').then(function (j) { S.status = j; S.statusAt = Date.now(); }, function (e) { S.statusErr = e; })
      .then(function () {
        S.loadingStatus = false; renderChat(); paintEntries();
        if (usable() && S.open) return loadPersona().then(function () { if (!S.cid && !S.msgs.length) renderChat(); });
      });
  }
  function loadPersona() {
    return api('GET', '/profile').then(function (j) { S.persona = j.persona ? Object.assign({}, DEFAULT_PERSONA, j.persona) : null; S.romanticAvailable = !!j.romantic_available; }, function () { /* defaults are fine */ });
  }

  /* ---------------------------------------------------------------- chat view */
  function stateCard(title, text, actionLabel, action) {
    var c = el('div', 'bc-state'); var ic = el('div', 'bc-state-ic'); ic.appendChild(icon('spark', 28));
    c.append(ic, el('h2', null, title), el('p', null, text));
    if (actionLabel) { var b = el('button', 'bc-btn', actionLabel, { type: 'button' }); b.addEventListener('click', action); c.appendChild(b); }
    return c;
  }
  function setComposer(on, why) {
    R.form.hidden = !on; R.input.disabled = !on || S.sending; updateSend();
  }
  function renderChat() {
    if (!S.open || S.view !== 'chat') return;
    R.msgs.textContent = ''; R.banner.hidden = true;
    R.h1.textContent = S.title || companionName();
    if (S.loadingStatus && !S.status) { R.msgs.appendChild(stateCard('Checking the companion…', 'One moment.')); setComposer(false); return; }
    if (S.statusErr && S.statusErr.code === 'signed_out') { R.msgs.appendChild(stateCard('Sign in to continue', 'The AI Companion is available to signed-in members.')); setComposer(false); return; }
    if (S.statusErr) { R.msgs.appendChild(stateCard('Can’t reach the companion', S.statusErr.message, 'Try again', function () { refreshStatus(true); })); setComposer(false); return; }
    if (!S.status) { setComposer(false); return; }
    if (ineligible()) { R.msgs.appendChild(stateCard(ADULTS_ONLY[0], ADULTS_ONLY[1])); setComposer(false); return; }
    if (!usable()) {
      R.msgs.appendChild(stateCard('The AI Companion isn’t available yet', S.status.enabled ? 'It is being set up. Please check back soon.' : 'It hasn’t been switched on for BMN yet. When it is, you’ll be able to chat here.'));
      setComposer(false); return;
    }
    setComposer(true);
    R.input.maxLength = (S.status.limits && S.status.limits.max_message_chars) || 4000;
    if (S.loadingMsgs && !S.msgs.length) { R.msgs.appendChild(stateCard('Opening chat…', '')); return; }
    if (!S.msgs.length && !S.sending) {
      var nm = companionName();
      R.msgs.appendChild(stateCard('Say hi to ' + nm, nm + ' is an AI companion. Chat about anything, get help learning something, or just talk. You can change their name, personality and style in settings.', 'Companion settings', function () { show('settings'); }));
      return;
    }
    if (S.hasMoreMsgs) { var more = el('button', 'bc-more', 'Load earlier messages', { type: 'button' }); more.addEventListener('click', loadOlder); R.msgs.appendChild(more); }
    S.msgs.forEach(function (m) { R.msgs.appendChild(bubble(m)); });
    if (S.sending) R.msgs.appendChild(typing());
    if (S.err) showError(S.err);
    R.msgs.scrollTop = R.msgs.scrollHeight;
  }
  function bubble(m) {
    var w = el('div', 'bc-row ' + (m.role === 'user' ? 'me' : 'ai'));
    var b = el('div', 'bc-bubble', m.content); w.appendChild(b);
    if (m.role === 'assistant') { w.insertBefore(el('span', 'bc-tag', 'AI'), b); }
    if (m.failed) { w.classList.add('failed'); w.appendChild(el('span', 'bc-failed', 'Not sent')); }
    return w;
  }
  function typing() { var w = el('div', 'bc-row ai'); w.appendChild(el('span', 'bc-tag', 'AI')); var b = el('div', 'bc-bubble bc-typing', null, { 'aria-label': companionName() + ' is typing', role: 'status' }); b.append(el('i'), el('i'), el('i')); w.appendChild(b); return w; }
  function showError(e) {
    R.banner.hidden = false; R.banner.textContent = '';
    R.banner.appendChild(el('span', null, e.message));
    if (e.retry) { var r = el('button', 'bc-retry', 'Retry', { type: 'button' }); r.addEventListener('click', function () { S.err = null; R.banner.hidden = true; send(true); }); R.banner.appendChild(r); }
    var x = el('button', 'bc-x', '×', { type: 'button', 'aria-label': 'Dismiss' }); x.addEventListener('click', function () { S.err = null; R.banner.hidden = true; }); R.banner.appendChild(x);
  }
  function onInput() {
    var ta = R.input; ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px';
    var max = (S.status && S.status.limits && S.status.limits.max_message_chars) || 4000, n = ta.value.length;
    R.count.hidden = n < max * 0.8; R.count.textContent = n + ' / ' + max; updateSend();
  }
  function updateSend() { R.send.disabled = S.sending || !R.input.value.trim() || R.form.hidden; }
  function saveDraft() { if (R.input) S.drafts[S.cid || 'new'] = R.input.value; }
  function saveDraftSoft() { }
  function restoreDraft() { R.input.value = S.drafts[S.cid || 'new'] || ''; onInput(); }

  function send(isRetry) {
    if (S.sending || !usable()) return;
    var text = isRetry && S.pending ? S.pending : R.input.value.trim();
    if (!text) return;
    S.err = null; S.pending = text; S.sending = true;
    if (!isRetry) { S.msgs.push({ role: 'user', content: text, local: true }); R.input.value = ''; S.drafts[S.cid || 'new'] = ''; onInput(); }
    else S.msgs.forEach(function (m) { if (m.failed) { m.failed = false; } });
    R.input.disabled = true; renderChat();
    var body = { message: text }; if (S.cid) body.conversation_id = S.cid;
    api('POST', '/chat', body).then(function (j) {
      if (!j || j.ai !== true || !j.message || typeof j.message.content !== 'string' || !j.user_message) throw Object.assign(new Error('The companion sent back something unexpected. Please try again.'), { code: 'bad_response' });
      return j;
    }).then(function (j) {
      S.msgs = S.msgs.filter(function (m) { return !m.local; });
      S.msgs.push(j.user_message, j.message);
      if (j.conversation) { S.cid = j.conversation.id; S.title = j.conversation.title; S.convsLoaded = false; }
      if (j.usage && S.status) S.status.usage = j.usage;
      S.pending = null; S.sending = false; R.input.disabled = false; renderChat(); show('chat'); R.input.focus && safeFocus();
    }, function (e) {
      S.sending = false; R.input.disabled = false;
      var last = S.msgs[S.msgs.length - 1]; if (last && last.local) last.failed = true;
      if (e.code === 'not_eligible') { S.status = Object.assign({}, S.status, { eligible: false }); S.msgs = S.msgs.filter(function (m) { return !m.local; }); S.pending = null; renderChat(); return; }\n      if (e.code === 'eligibility_unavailable') { S.msgs = S.msgs.filter(function (m) { return !m.local; }); S.pending = null; S.err = { message: e.message || 'We could not check your saved birthday. Please try again.', retry: true }; renderChat(); return; }
      if (e.code === 'disabled' || e.code === 'not_configured' || e.code === 'not_ready') { S.status = Object.assign({}, S.status, { enabled: e.code !== 'disabled', configured: false }); S.msgs = S.msgs.filter(function (m) { return !m.local; }); S.pending = null; renderChat(); return; }
      var msg = e.message;
      if (e.code === 'rate_limited' && e.retryAfter) msg += ' (try again in ' + e.retryAfter + 's)';
      var retryable = ['network', 'timeout', 'provider_error', 'busy', 'storage_error', 'server_error', 'bad_response', 'rate_limited'].indexOf(e.code) >= 0 || e.status >= 500;
      if (e.code === 'signed_out') retryable = false;
      if (!retryable) { S.msgs = S.msgs.filter(function (m) { return !m.local; }); R.input.value = text; S.pending = null; onInput(); }
      S.err = { message: msg, retry: retryable }; renderChat();
    });
  }
  function safeFocus() { safe(function () { if (matchMedia('(hover:hover) and (pointer:fine)').matches) R.input.focus(); }); }

  function newChat() {
    if (S.sending) return;
    saveDraft(); S.cid = null; S.title = ''; S.msgs = []; S.hasMoreMsgs = false; S.err = null; S.pending = null;
    show('chat'); restoreDraft(); if (usable()) safeFocus();
  }
  function openChat(c) {
    S.cid = c.id; S.title = c.title; S.msgs = []; S.loadingMsgs = true; S.err = null; show('chat'); restoreDraft();
    api('GET', '/history?limit=40&conversation_id=' + encodeURIComponent(c.id)).then(function (j) {
      if (S.cid !== c.id) return; S.msgs = j.messages || []; S.hasMoreMsgs = !!j.has_more; S.loadingMsgs = false; renderChat();
    }, function (e) {
      if (S.cid !== c.id) return; S.loadingMsgs = false; S.err = { message: e.message, retry: false }; renderChat();
    });
  }
  function loadOlder() {
    if (S.loadingMsgs || !S.msgs.length || !S.cid) return; S.loadingMsgs = true; var id = S.cid, first = S.msgs[0].created_at;
    var prevH = R.msgs.scrollHeight;
    api('GET', '/history?limit=40&conversation_id=' + encodeURIComponent(id) + '&before=' + encodeURIComponent(first)).then(function (j) {
      S.loadingMsgs = false; if (S.cid !== id) return; S.msgs = (j.messages || []).concat(S.msgs); S.hasMoreMsgs = !!j.has_more; renderChat(); R.msgs.scrollTop = R.msgs.scrollHeight - prevH;
    }, function () { S.loadingMsgs = false; });
  }

  /* ---------------------------------------------------------------- history view */
  function loadConvs(more) {
    S.convsErr = null;
    var before = more && S.convs.length ? '&before=' + encodeURIComponent(S.convs[S.convs.length - 1].updated_at) : '';
    return api('GET', '/conversations?limit=30' + before).then(function (j) {
      S.convs = more ? S.convs.concat(j.conversations || []) : (j.conversations || []); S.convsMore = !!j.has_more; S.convsLoaded = true;
    }, function (e) { S.convsErr = e; S.convsLoaded = true; });
  }
  function renderHistory() {
    if (S.view !== 'history') return;
    var p = R.histPane; p.textContent = '';
    if (ineligible()) { p.appendChild(stateCard(ADULTS_ONLY[0], ADULTS_ONLY[1])); return; }
    if (!usable()) { p.appendChild(stateCard('Nothing to show', 'The AI Companion isn’t available yet.')); return; }
    if (!S.convsLoaded) { p.appendChild(stateCard('Loading your chats…', '')); loadConvs(false).then(renderHistory); return; }
    if (S.convsErr) { p.appendChild(stateCard('Couldn’t load your chats', S.convsErr.message, 'Try again', function () { S.convsLoaded = false; renderHistory(); })); return; }
    if (!S.convs.length) { p.appendChild(stateCard('No chats yet', 'Your conversations with the companion will show up here.', 'Start a chat', newChat)); return; }
    var list = el('div', 'bc-list', null, { role: 'list' });
    S.convs.forEach(function (c) {
      var row = el('div', 'bc-conv' + (c.id === S.cid ? ' on' : ''), null, { role: 'listitem' });
      var open = el('button', 'bc-conv-main', null, { type: 'button' }); open.append(el('strong', null, c.title), el('small', null, ago(c.updated_at)));
      open.addEventListener('click', function () { openChat(c); });
      var del = btn('bc-conv-del', 'Delete chat ' + c.title); del.appendChild(icon('trash', 18)); del.addEventListener('click', function () { confirmDelete(c); });
      row.append(open, del); list.appendChild(row);
    });
    p.appendChild(list);
    if (S.convsMore) { var m = el('button', 'bc-more', 'Show more', { type: 'button' }); m.addEventListener('click', function () { loadConvs(true).then(renderHistory); }); p.appendChild(m); }
  }
  function confirmDelete(c) {
    R.sheet.hidden = false; R.sheet.textContent = '';
    var box = el('div', 'bc-sheetbox', null, { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Delete chat' });
    box.append(el('h2', null, 'Delete this chat?'), el('p', null, '“' + c.title + '” and all its messages will be permanently deleted. This can’t be undone.'));
    var row = el('div', 'bc-sheetrow'); var cancel = el('button', 'bc-btn', 'Cancel', { type: 'button' }); var ok = el('button', 'bc-btn bc-danger', 'Delete', { type: 'button' });
    cancel.addEventListener('click', closeSheet);
    ok.addEventListener('click', function () {
      ok.disabled = true; ok.textContent = 'Deleting…';
      api('DELETE', '/conversations/' + encodeURIComponent(c.id)).then(function () {
        S.convs = S.convs.filter(function (x) { return x.id !== c.id; }); delete S.drafts[c.id];
        if (S.cid === c.id) { S.cid = null; S.title = ''; S.msgs = []; }
        closeSheet(); renderHistory();
      }, function (e) { if (e.status === 404) { S.convs = S.convs.filter(function (x) { return x.id !== c.id; }); closeSheet(); renderHistory(); return; } ok.disabled = false; ok.textContent = 'Delete'; var er = box.querySelector('.bc-sheeterr') || box.insertBefore(el('p', 'bc-sheeterr'), row); er.textContent = e.message; });
    });
    row.append(cancel, ok); box.appendChild(row); R.sheet.appendChild(box); ok.focus && ok.focus();
    R.sheet.onclick = function (ev) { if (ev.target === R.sheet) closeSheet(); };
  }
  function closeSheet() { R.sheet.hidden = true; R.sheet.textContent = ''; }

  /* ---------------------------------------------------------------- settings view */
  function renderSettings() {
    var p = R.setPane; p.textContent = '';
    if (ineligible()) { p.appendChild(stateCard(ADULTS_ONLY[0], ADULTS_ONLY[1])); return; }
    if (!usable()) { p.appendChild(stateCard('Settings aren’t available yet', 'You can set up your companion’s name and personality as soon as the AI Companion is switched on.')); return; }
    var P = Object.assign({}, DEFAULT_PERSONA, S.persona || {}); P.traits = (P.traits || []).slice();
    var form = el('form', 'bc-set', null, { autocomplete: 'off' });
    function field(label, input, hint) { var l = el('label', 'bc-field'); l.append(el('span', null, label), input); if (hint) l.appendChild(el('small', null, hint)); return l; }
    var name = el('input', null, null, { type: 'text', maxlength: '30', value: P.companion_name, 'aria-label': 'Companion name' }); name.value = P.companion_name;
    var me = el('input', null, null, { type: 'text', maxlength: '30', placeholder: 'What should they call you?' }); me.value = P.user_name;
    var lang = el('input', null, null, { type: 'text', maxlength: '30', placeholder: 'e.g. English, Pidgin, Yoruba' }); lang.value = P.language;
    var notes = el('textarea', null, null, { rows: '3', maxlength: '300', placeholder: 'Anything about how you want them to talk (style only)' }); notes.value = P.custom_notes;
    form.append(field('Companion name', name), field('Your name', me));
    // relationship
    var relSel = el('div', 'bc-opts', null, { role: 'radiogroup', 'aria-label': 'Relationship style' });
    var rels = REL.concat(S.romanticAvailable ? ROMANTIC : []);
    var adultBox = el('small', 'bc-adultnote', 'A fictional style available only to members aged 18 and older.');
    function paintRel() {
      relSel.textContent = '';
      rels.forEach(function (r) {
        var b = el('button', 'bc-opt' + (P.relationship === r[0] ? ' on' : ''), null, { type: 'button', role: 'radio', 'aria-checked': String(P.relationship === r[0]) });
        b.append(el('strong', null, r[1]), el('small', null, r[2])); b.addEventListener('click', function () { P.relationship = r[0]; paintRel(); }); relSel.appendChild(b);
      });
      adultBox.hidden = !(S.romanticAvailable && (P.relationship === 'girlfriend_style' || P.relationship === 'boyfriend_style'));
    }
    paintRel();
    var relF = el('div', 'bc-field'); relF.append(el('span', null, 'Relationship style'), relSel, adultBox); form.appendChild(relF);
    // traits
    var tr = el('div', 'bc-chips'); var trHint = el('small', null, 'Pick up to 4');
    function paintTraits() {
      tr.textContent = '';
      TRAITS.filter(function (t) { return t !== 'romantic' || S.romanticAvailable; }).forEach(function (t) {
        var on = P.traits.indexOf(t) >= 0; var c = el('button', 'bc-chip' + (on ? ' on' : ''), t.charAt(0).toUpperCase() + t.slice(1), { type: 'button', 'aria-pressed': String(on) });
        c.addEventListener('click', function () { var i = P.traits.indexOf(t); if (i >= 0) P.traits.splice(i, 1); else if (P.traits.length < 4) P.traits.push(t); paintTraits(); }); tr.appendChild(c);
      });
    }
    paintTraits(); var trF = el('div', 'bc-field'); trF.append(el('span', null, 'Personality'), tr, trHint); form.appendChild(trF);
    function slider(label, names, key) {
      var r = el('input', null, null, { type: 'range', min: '0', max: '3', step: '1', 'aria-label': label }); r.value = String(P[key]);
      var out = el('b', null, names[P[key]]); r.addEventListener('input', function () { P[key] = Number(r.value); out.textContent = names[P[key]]; });
      var f = el('div', 'bc-field'); var top = el('span', 'bc-slidetop'); top.append(label + ': ', out); f.append(top, r); return f;
    }
    form.append(slider('Playfulness', PLAY, 'playfulness'), slider('Affection', AFF, 'affection'), field('Preferred language', lang, 'They reply in whatever you write in unless you set this.'), field('Style notes', notes, 'Preferences only. They can’t override the companion’s safety rules.'));
    form.appendChild(el('p', 'bc-note', 'The companion is an AI. Your chats are stored in your BMN account so you can come back to them, and you can delete any chat from History.'));
    var msg = el('p', 'bc-savemsg', null, { role: 'status', 'aria-live': 'polite' });
    var save = el('button', 'bc-btn bc-primary', 'Save settings', { type: 'submit' });
    form.append(msg, save);
    form.addEventListener('submit', function (e) {
      e.preventDefault(); save.disabled = true; save.textContent = 'Saving…'; msg.textContent = ''; msg.className = 'bc-savemsg';
      var persona = { companion_name: name.value, user_name: me.value, relationship: P.relationship, traits: P.traits, playfulness: P.playfulness, affection: P.affection, language: lang.value, custom_notes: notes.value };
      api('PUT', '/profile', { persona: persona }).then(function (j) {
        S.persona = Object.assign({}, DEFAULT_PERSONA, j.persona || persona); S.romanticAvailable = !!j.romantic_available;
        save.disabled = false; save.textContent = 'Save settings'; msg.textContent = 'Saved. Your companion will use this from your next message.'; msg.classList.add('ok');
      }, function (er) { save.disabled = false; save.textContent = 'Save settings'; msg.textContent = er.message; msg.classList.add('bad'); });
    });
    p.appendChild(form);

    // Owner-only public BMN Team publishing. The server re-checks owner status
    // and writes through the existing @bmnteam profile; this UI is not a trust boundary.
    if (S.status && S.status.owner === true) {
      var team = el('section', 'bc-set');
      team.appendChild(el('h3', null, 'BMN Team · @bmnteam'));
      team.appendChild(el('p', 'bc-note', 'Publish an official public update as the BMN Team backup account. The server verifies owner access before publishing.'));
      var teamInput = el('textarea', null, null, { rows: '3', maxlength: '500', placeholder: 'Write a public BMN Board update…', 'aria-label': 'BMN Team Board post' });
      var teamStatus = el('p', 'bc-savemsg', null, { role: 'status', 'aria-live': 'polite' });
      var teamButton = el('button', 'bc-btn bc-primary', 'Publish as @bmnteam', { type: 'button' });
      teamButton.addEventListener('click', function () {
        var body = teamInput.value.trim();
        if (!body || body.length > 500) { teamStatus.textContent = 'Write 1–500 characters first.'; teamStatus.className = 'bc-savemsg bad'; return; }
        teamButton.disabled = true; teamButton.textContent = 'Publishing…'; teamStatus.textContent = ''; teamStatus.className = 'bc-savemsg';
        api('POST', '/owner/board/post', { body: body }).then(function () {
          teamInput.value = ''; teamButton.disabled = false; teamButton.textContent = 'Publish as @bmnteam';
          teamStatus.textContent = 'Published as @bmnteam.'; teamStatus.classList.add('ok');
          if (window.BMNBoard && typeof window.BMNBoard.refresh === 'function') window.BMNBoard.refresh();
        }, function (er) {
          teamButton.disabled = false; teamButton.textContent = 'Publish as @bmnteam';
          teamStatus.textContent = er.message || 'Could not publish the Board post.'; teamStatus.classList.add('bad');
        });
      });
      team.append(teamInput, teamStatus, teamButton); p.appendChild(team);
    }
  }

  /* ---------------------------------------------------------------- entry point in Messages */
  function paintEntries() {
    var sub = D.querySelector('.bc-entry small'); if (!sub) return;
    sub.textContent = !S.status ? 'Chat with your AI companion' : usable() ? 'Chat with your AI companion' : ineligible() ? 'AI chat · members aged 13+' : 'AI chat · not available yet';
  }
  var entryObserver = null;
  function ensureEntry() {
    var sc = D.getElementById('bmListScroll'); if (!sc) return;
    // The Inbox list is rebuilt during refreshes and filter changes. Keep the direct AI chat entry pinned
    // in the scroll container rather than relying only on the one-time Inbox.open hook.
    if (!entryObserver && window.MutationObserver) {
      entryObserver = new MutationObserver(function () {
        var current = D.getElementById('bmListScroll');
        if (current && !current.querySelector('.bc-entry')) ensureEntry();
      });
      entryObserver.observe(sc, { childList: true, subtree: true });
    }
    var row = sc.querySelector('.bc-entry');
    if (!row) {
      row = el('button', 'bc-entry', null, { type: 'button' });
      var ic = el('span', 'bc-entry-ic', null, { 'aria-hidden': 'true' }); ic.appendChild(icon('spark', 19));
      var tx = el('span', 'bc-entry-t'); tx.append(el('strong', null, 'AI Companion'), el('small', null, 'Chat with your AI companion'));
      row.append(ic, tx); row.addEventListener('click', open);
    }
    var n = sc.querySelector('.bmnn-act');
    if (n) { if (n.nextSibling !== row) n.after(row); } else if (sc.firstChild !== row) sc.insertBefore(row, sc.firstChild);
    paintEntries();
    if (!S.status && !S.loadingStatus && !S.statusErr) session().then(function (s) { if (s && s.access_token) { api('GET', '/status').then(function (j) { S.status = j; S.statusAt = Date.now(); paintEntries(); }, function () { }); } });
  }
  function hookInbox() {
    var I = window.BMNRealInbox; if (!I) return false; if (I.__bmc) return true; I.__bmc = true;
    var o = I.open;
    I.open = function () { var r = o.apply(this, arguments); safe(ensureEntry); setTimeout(function () { safe(ensureEntry); }, 60); setTimeout(function () { safe(ensureEntry); }, 400); return r; };
    var oc = I.close; I.close = function () { if (S.open) close(); return oc.apply(this, arguments); };
    return true;
  }
  (function wait() { var n = 0; (function t() { if (hookInbox() || ++n > 100) return; setTimeout(t, 100); })(); })();

  window.__bmnCompanionStepBack = function () { if (S.open) { onBack(); return true; } return false; };   // browser Back button (index.html)
  window.BMNCompanion = { open: open, close: close, _state: S };
})();
