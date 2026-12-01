'use strict';
/* TEST-ONLY provider. It cannot be selected through environment variables (config.js rejects AI_PROVIDER=mock unless a test passes
   allowMock). It exists so the engine can be tested without a paid provider. It is not an assistant and must never answer members. */
const { ProviderError } = require('../errors');

function createMock({ reply = () => 'ok', usage = null, fail = null, delayMs = 0, name = 'mock' } = {}) {
  const calls = [];
  return {
    name,
    calls,
    async generate(req) {
      calls.push(JSON.parse(JSON.stringify({ system: req.system, messages: req.messages, maxOutputTokens: req.maxOutputTokens, temperature: req.temperature })));
      if (delayMs) await new Promise((r, j) => { const t = setTimeout(r, delayMs); req.signal && req.signal.addEventListener('abort', () => { clearTimeout(t); j(Object.assign(new Error('aborted'), { name: 'AbortError' })); }); });
      if (fail) { const f = typeof fail === 'function' ? fail(calls.length) : fail; if (f) throw (f instanceof Error ? f : new ProviderError(f.code || 'unavailable', 'mock failure', f)); }
      const text = typeof reply === 'function' ? reply(req, calls.length) : String(reply);
      const u = typeof usage === 'function' ? usage(req, text) : usage;
      return { text, inputTokens: u ? u.inputTokens : 10, outputTokens: u ? u.outputTokens : 5, finishReason: 'stop' };
    },
  };
}

module.exports = { createMock };
