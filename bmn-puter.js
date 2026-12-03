/* BMN Puter.js bridge.
   This is intentionally browser-authorized: each member signs in to their own Puter account and approves use.
   It does not expose or store a BMN API key and never silently falls back to another Puter provider. */
(function (global) {
  'use strict';
  if (global.BMNPuter) return;
  var loading = null;
  function load() {
    if (global.puter && global.puter.ai && typeof global.puter.ai.chat === 'function') return Promise.resolve(global.puter);
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-bmn-puter-sdk]');
      if (existing) {
        existing.addEventListener('load', function () { resolve(global.puter); }, { once: true });
        existing.addEventListener('error', function () { loading = null; reject(new Error('Puter.js could not be loaded.')); }, { once: true });
        return;
      }
      var script = document.createElement('script');
      script.src = 'https://js.puter.com/v2/';
      script.async = true;
      script.dataset.bmnPuterSdk = 'true';
      script.onload = function () { resolve(global.puter); };
      script.onerror = function () { loading = null; reject(new Error('Puter.js could not be loaded.')); };
      document.head.appendChild(script);
    }).then(function (puter) {
      if (!puter || !puter.ai || typeof puter.ai.chat !== 'function') throw new Error('Puter.js is unavailable.');
      return puter;
    });
    return loading;
  }
  global.BMNPuter = {
    available: function () { return !!(global.puter && global.puter.ai && typeof global.puter.ai.chat === 'function'); },
    isSignedIn: function () { try { return !!(global.puter && global.puter.auth && global.puter.auth.isSignedIn()); } catch (_) { return false; } },
    signIn: function () { return load().then(function (puter) { return puter.auth.signIn(); }); },
    chat: function (messages, options) {
      options = options || {};
      if (options.consent !== true) return Promise.reject(new Error('Explicit Puter usage consent is required.'));
      if (!Array.isArray(messages) || !messages.length) return Promise.reject(new Error('A conversation is required.'));
      var safeMessages = messages.map(function (m) {
        if (!m || !['system', 'user', 'assistant'].includes(m.role)) throw new Error('Invalid conversation message.');
        return { role: m.role, content: String(m.content || '').slice(0, 20000) };
      });
      return load().then(function (puter) {
        if (!puter.auth.isSignedIn()) throw new Error('Sign in to your Puter account first.');
        var request = { fallback: false };
        if (typeof options.model === 'string' && options.model.trim()) request.model = options.model.trim().slice(0, 120);
        if (typeof options.provider === 'string' && options.provider.trim()) request.provider = options.provider.trim().slice(0, 80);
        return puter.ai.chat(safeMessages, request);
      }).then(function (result) {
        var text = typeof result === 'string' ? result : result && result.message && result.message.content;
        if (typeof text !== 'string' || !text.trim()) throw new Error('Puter returned an empty response.');
        return { text: text.trim(), provider: 'puter', model: options.model || null, user_authorized: true };
      });
    }
  };
})(window);
