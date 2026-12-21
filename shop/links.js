'use strict';
/* Link safety for Shop listings. Every rule here is deterministic and tested; nothing is guessed.
   checkLink(raw, wantedType)  -> { ok, url, host, type, reason }      (shape and "does this look like a trap" rules, no network)
   assessReachability(url,...) -> { state: 'alive'|'dead'|'unsafe'|'unknown', reason }   (DNS + one status request, SSRF-safe, body never read)
   safeBrowsing(url,...)       -> { state: 'clean'|'unsafe'|'unknown' }  (Google Safe Browsing, only when GOOGLE_SAFE_BROWSING_KEY is set)
   Limits (also in README): a brand-new phishing site that no list knows yet cannot be recognised by rules; the report button and the
   periodic re-check are the second line of defence. */
const dns = require('node:dns').promises;
const net = require('node:net');

const LINK_TYPES = ['whatsapp', 'telegram', 'instagram', 'facebook', 'tiktok', 'x', 'youtube', 'website'];
const TYPE_HOSTS = {
  whatsapp: ['wa.me', 'whatsapp.com'], telegram: ['t.me', 'telegram.me', 'telegram.org'], instagram: ['instagram.com'],
  facebook: ['facebook.com', 'fb.com', 'fb.me'], tiktok: ['tiktok.com'], x: ['x.com', 'twitter.com'], youtube: ['youtube.com', 'youtu.be']
};
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'cutt.ly', 'is.gd', 'rb.gy', 'shorturl.at', 'ow.ly', 'buff.ly', 'goo.gl', 'tiny.cc', 'rebrand.ly', 'v.gd', 'lnkd.in', 'adf.ly', 'bl.ink', 'shorte.st', 'clck.ru', 'trib.al', 'soo.gd', 's.id', 'qr.ae', 'urlz.fr', 'x.co', 'lc.cx', 'linktr.ee.link']);
const BAD_TLDS = new Set(['zip', 'mov', 'tk', 'ml', 'ga', 'cf', 'gq', 'click', 'country', 'kim', 'work', 'support', 'loan', 'download', 'review', 'party', 'stream', 'science', 'men', 'bid', 'trade', 'accountant', 'cricket', 'racing', 'win', 'gdn']);
const BAD_FILES = /\.(?:apk|exe|msi|scr|bat|cmd|dmg|pkg|jar|ipa|zip|rar|7z|iso|ps1|vbs|deb|appimage)(?:$|[?#])/i;
// brand word -> domains that really belong to it. A host that contains the word but is not one of these is an imitation.
const BRANDS = {
  paypal: ['paypal.com', 'paypal.me'], binance: ['binance.com'], coinbase: ['coinbase.com'], metamask: ['metamask.io'], whatsapp: ['whatsapp.com', 'wa.me'],
  instagram: ['instagram.com'], facebook: ['facebook.com'], google: ['google.com'], apple: ['apple.com', 'icloud.com'], icloud: ['icloud.com', 'apple.com'],
  microsoft: ['microsoft.com'], netflix: ['netflix.com'], telegram: ['telegram.org', 'telegram.me', 't.me'], tiktok: ['tiktok.com'], paystack: ['paystack.com', 'paystack.co'],
  flutterwave: ['flutterwave.com'], opay: ['opayweb.com', 'opay-nigeria.com'], gtbank: ['gtbank.com'], moniepoint: ['moniepoint.com']
};
const TWO_PART_TLDS = new Set(['co.uk', 'com.ng', 'org.ng', 'co.za', 'com.gh', 'co.ke', 'com.au', 'co.in', 'com.br']);

function registrable(host) {
  const p = host.split('.');
  if (p.length <= 2) return host;
  const two = p.slice(-2).join('.');
  return TWO_PART_TLDS.has(two) ? p.slice(-3).join('.') : two;
}
const hostIs = (host, domains) => domains.some((d) => host === d || host.endsWith('.' + d));

function fail(reason) { return { ok: false, reason }; }

function checkLink(raw, wantedType) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return fail('Add the link people should open to buy or ask about this.');
  if (s.length > 500) return fail('That link is too long.');
  if (/[\s<>"'`\\]/.test(s)) return fail('That link has characters a web address cannot contain.');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch (_) { return fail('That is not a valid web address.'); }
  if (u.protocol !== 'https:') return fail('Only secure https:// links are allowed.');
  if (u.username || u.password) return fail('Links with a name or password inside are not allowed.');
  if (u.port && u.port !== '443') return fail('Links with a custom port are not allowed.');
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (net.isIP(host) || /^\[.*\]$/.test(host)) return fail('Links to a number address are not allowed. Use a normal website name.');
  if (!host.includes('.') || /\.(?:local|localhost|internal|lan|home|corp|test|invalid)$/.test(host) || host === 'localhost') return fail('That address is not a public website.');
  if (host.split('.').some((l) => l.startsWith('xn--'))) return fail('Links with look-alike (international) characters are not allowed.');
  if (!/^[a-z0-9.-]+$/.test(host)) return fail('That link has unusual characters in the website name.');
  const tld = host.split('.').pop();
  if (BAD_TLDS.has(tld)) return fail('Links ending in .' + tld + ' are blocked because they are often used for scams.');
  const reg = registrable(host);
  if (SHORTENERS.has(reg) || SHORTENERS.has(host)) return fail('Shortened links (like bit.ly) are not allowed. Paste the full link.');
  if (BAD_FILES.test(u.pathname + u.search)) return fail('Links that download a file or app are not allowed.');
  for (const [brand, legit] of Object.entries(BRANDS)) {
    if (host.includes(brand) && !hostIs(host, legit)) return fail('That link looks like it imitates ' + brand + '. Use the real address.');
  }
  let type = 'website';
  for (const [t, domains] of Object.entries(TYPE_HOSTS)) if (hostIs(host, domains)) { type = t; break; }
  const want = LINK_TYPES.includes(wantedType) ? wantedType : null;
  if (want && want !== 'website' && type !== want) return fail('That is not a ' + ({ whatsapp: 'WhatsApp', telegram: 'Telegram', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', x: 'X', youtube: 'YouTube' }[want]) + ' link. Pick "Website" or paste the right link.');
  u.hash = '';
  return { ok: true, url: u.toString(), host, type: want && want !== 'website' ? want : type };
}

/* ---------- network checks ---------- */
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v === '::1' || v === '::') return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) return isPrivateIp(mapped[1]);
  return /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
}

async function assessReachability(url, { fetchImpl = globalThis.fetch, lookup = (h) => dns.lookup(h, { all: true }), timeoutMs = 5000 } = {}) {
  let u; try { u = new URL(url); } catch (_) { return { state: 'dead', reason: 'Not a valid address.' }; }
  let addrs;
  try { addrs = await lookup(u.hostname); } catch (e) {
    return /ENOTFOUND|ENODATA/.test(String(e && e.code)) ? { state: 'dead', reason: 'This website address does not exist.' } : { state: 'unknown', reason: 'Could not look the address up right now.' };
  }
  if (!addrs || !addrs.length) return { state: 'dead', reason: 'This website address does not exist.' };
  if (addrs.some((a) => isPrivateIp(a.address))) return { state: 'unsafe', reason: 'This address points inside a private network.' };
  const social = Object.values(TYPE_HOSTS).some((d) => hostIs(u.hostname, d));
  if (social || typeof fetchImpl !== 'function') return { state: 'unknown', reason: 'Not checked (these sites block automatic checks).' };
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { method: 'GET', redirect: 'manual', signal: ctl.signal, headers: { 'user-agent': 'BMN-LinkCheck/1.0', accept: 'text/html,*/*;q=0.5', range: 'bytes=0-0' } });
    try { r.body && r.body.cancel && r.body.cancel(); } catch (_) {}
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers && r.headers.get && r.headers.get('location');
      if (!loc) return { state: 'unknown', reason: 'Redirects without a destination.' };
      let next; try { next = new URL(loc, url).toString(); } catch (_) { return { state: 'unsafe', reason: 'Redirects to an invalid address.' }; }
      const c = checkLink(next);
      return c.ok ? { state: 'alive', reason: 'Redirects to ' + c.host + '.' } : { state: 'unsafe', reason: 'Redirects somewhere that is not allowed (' + c.reason + ')' };
    }
    if (r.status === 404 || r.status === 410) return { state: 'dead', reason: 'The page was not found (' + r.status + ').' };
    if (r.status >= 200 && r.status < 300) return { state: 'alive', reason: 'OK' };
    return { state: 'unknown', reason: 'The site answered ' + r.status + '.' };
  } catch (_) { return { state: 'unknown', reason: 'The site did not answer in time.' }; }
  finally { clearTimeout(t); }
}

async function safeBrowsing(url, { key, fetchImpl = globalThis.fetch, timeoutMs = 4000 } = {}) {
  if (!key || typeof fetchImpl !== 'function') return { state: 'unknown' };
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl('https://safebrowsing.googleapis.com/v4/threatMatches:find?key=' + encodeURIComponent(key), {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify({ client: { clientId: 'bmn-shop', clientVersion: '1.0' }, threatInfo: { threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'], platformTypes: ['ANY_PLATFORM'], threatEntryTypes: ['URL'], threatEntries: [{ url }] } })
    });
    if (!r.ok) return { state: 'unknown' };
    const j = await r.json().catch(() => null);
    if (!j) return { state: 'unknown' };
    return j.matches && j.matches.length ? { state: 'unsafe' } : { state: 'clean' };
  } catch (_) { return { state: 'unknown' }; } finally { clearTimeout(t); }
}

module.exports = { LINK_TYPES, checkLink, assessReachability, safeBrowsing, isPrivateIp, registrable };
