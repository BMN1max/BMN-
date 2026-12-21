'use strict';
/* Shop "Intelligence": automatic checks on a listing's words. Rule based, deterministic, and tested. It rejects a listing BEFORE it is saved,
   so nothing bad ever appears in the Shop. Honest limits: it knows the words and tricks listed below (including spaced-out letters and
   number-for-letter swaps); it cannot understand a photo (see image-check.js) and a brand-new scam wording can slip past until someone reports it.
   Everyday uses that contain a blocked word ("glue gun", "weed killer", "nude lipstick") are allowed on purpose. */
const { checkLink } = require('./links');

const CATEGORIES = [
  { id: 'fashion', label: 'Fashion' }, { id: 'electronics', label: 'Electronics' }, { id: 'beauty', label: 'Beauty' }, { id: 'home', label: 'Home and garden' },
  { id: 'food', label: 'Food and drinks' }, { id: 'services', label: 'Services' }, { id: 'art', label: 'Art and crafts' }, { id: 'books', label: 'Books and courses' },
  { id: 'sports', label: 'Sports and fitness' }, { id: 'vehicles', label: 'Vehicles' }, { id: 'digital', label: 'Digital goods' }, { id: 'kids', label: 'Kids and baby' }, { id: 'other', label: 'Other' }
];
const CURRENCIES = ['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR', 'XOF', 'CAD', 'INR', 'AED'];

// innocent phrases removed before checking (so "glue gun" is not a weapon and "nude lipstick" is not adult content)
const ALLOW = /\b(?:bath|shower|cheese|fizzy|bubble|sex\s+on\s+the\s+beach\s+)?bombs?\s+(?:set|gift|sets|gifts|fizzer|fizzers)\b|\bbath\s+bombs?\b|\bshower\s+bombs?\b|\bphoto\s?bomb\w*\b|\bbomber\s+jackets?\b|\b(?:glue|hot[- ]?glue|nail|staple|spray|water|heat|grease|caulk(?:ing)?|massage|paint|foam|toy|nerf|bb|rivet|soldering|tattoo|squirt|steam)\s+guns?\b|\bgun\s*metal\b|\bguns?\s+(?:holder|stand)\s+for\s+(?:glue|hot)\b|\bweed\s+(?:killer|eater|whacker|control|barrier|cutter|trimmer|sprayer|puller|wacker)\b|\bnude\s+(?:shade|color|colour|lip\w*|heels?|shoes?|bag|makeup|make-up|palette|tone|pink|beige|gloss|nails?|sandals?|dress|bra|stockings?|tights?|foundation)\b|\bnaked\s+(?:cake|oats|juice|smoothie)\b|\bxxl\b|\bcrack(?:ed)?\s+(?:screen|nuts?|pepper|wheat|protector|repair)\b|\bbullet\s+(?:journal|point|proof\s+coffee|blender|train)\b|\bammo\s+can\b/g;

// [regex on normalised text, code, message]
const RULES = [
  [/\b(?:guns?|firearms?|pistols?|rifles?|handguns?|shotguns?|revolvers?|ak\s?-?47s?|ar\s?-?15s?|glocks?|ammo|ammunition|bullets?|cartridges?\s+for\s+(?:gun|rifle)|grenades?|bombs?|pipe\s+bombs?|explosives?|detonators?|landmines?|silencers?|suppressors?|machine\s?guns?|assault\s+rifles?|airsoft|taser(?:s)?|stun\s+guns?)\b/, 'weapons', 'Guns, ammunition, explosives and other weapons cannot be sold here.'],
  [/\b(?:cocaine|heroin|meth(?:amphetamine)?|mdma|molly|lsd|fentanyl|xanax|codeine|tramadol|weed|cannabis|marijuana|ganja|kush|skunk|ecstasy|opium|crack\s+cocaine|percocet|oxycontin|adderall|ketamine|abortion\s+pills?|cough\s+syrup\s+(?:for|to)\s+(?:high|sleep))\b/, 'drugs', 'Drugs and controlled medicines cannot be sold here.'],
  [/\b(?:nudes?|naked|porn\w*|xxx|nsfw|escorts?|sex\s+tapes?|sex\s+toys?|onlyfans|erotic\w*|hook\s?ups?|brothel|sugar\s+(?:daddy|mummy|mommy)|adult\s+(?:content|video|videos)|strip\s?tease|fetish|lap\s+dance|call\s+girls?|sexual\s+services?)\b/, 'adult', 'Adult and sexual content cannot be sold here.'],
  [/\b(?:fake|forged|counterfeit|cloned|stolen|hacked)\s+(?:id|ids|passports?|licen[cs]es?|certificates?|documents?|money|notes|currency|cards?|accounts?|phones?|iphones?|degrees?)\b|\bcarding\b|\bcvv\b|\bbank\s+logs?\b|\bcash\s?out\s+(?:method|logs?)\b|\bflash(?:ed)?\s+(?:usdt|btc|bitcoin)\b|\bswipe\s+(?:the\s+)?card\b|\bcredit\s+card\s+dumps?\b|\bfullz\b/, 'illegal', 'Fake, stolen or hacked goods and documents cannot be sold here.'],
  [/\b(?:double|triple|multiply)\s+your\s+(?:money|crypto|bitcoin|investment|funds)\b|\bguarantee[d]?\s+(?:returns?|profits?|income|roi)\b|\brisk[- ]?free\s+(?:returns?|profits?|investment)\b|\bforex\s+(?:signals?|mentor|trading\s+(?:course|group))\b|\bbinary\s+options?\b|\bponzi\b|\bget\s+rich\s+(?:quick|fast)\b|\bearn\s+\$?\d[\d,]*\s*(?:k|usd|dollars|naira|per\s+(?:day|week|hour)|daily|weekly)\b|\binvestment\s+(?:plan|package|opportunity)s?\b|\bsend\s+me\s+(?:your\s+)?(?:otp|password|pin|seed\s+phrase|private\s+key)\b|\b(?:registration|activation|processing)\s+fee\s+(?:to|before|required)\b|\bloan\s+(?:without|with\s+no)\s+(?:collateral|credit\s+check)\b|\bmoney\s+flip(?:ping)?\b|\bpyramid\s+scheme\b/, 'scam', 'Get-rich-quick, investment and advance-fee offers are not allowed here.'],
  [/\b(?:human\s+organs?|kidneys?\s+(?:for\s+sale|wanted)|sell\s+(?:my\s+)?kidney|babies\s+for\s+sale|baby\s+for\s+sale|child\s+for\s+sale|human\s+trafficking|ivory|pangolin|rhino\s+horn|bush\s?meat|endangered\s+species)\b/, 'exploitation', 'People, organs and protected animals cannot be sold here.'],
  [/\b(?:suicide\s+(?:kit|method)s?|self\s+harm\s+(?:kit|tools?)|poison\s+(?:to|for)\s+(?:kill|harm)|how\s+to\s+(?:kill|hurt)\s+(?:someone|a\s+person)|hitman|hit\s+man|assassin\s+for\s+hire|kill\s+for\s+hire)\b/, 'harm', 'Anything meant to harm people is not allowed here.'],
  [/\b(?:nin\s+slips?|bvn\s+(?:for|to)\s+(?:sale|sell|buy)|database\s+of\s+(?:phone\s+numbers?|emails?|bvn|nin)|leaked\s+(?:data|nudes?|photos?|videos?)|phone\s+number\s+(?:list|leads?)\s+for\s+sale)\b/, 'privacy', 'Selling or sharing people\u2019s private data is not allowed here.']
];
const SEVERE = new Set(['weapons', 'drugs', 'adult', 'illegal', 'exploitation', 'harm', 'privacy']);

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'l', '\u00a3': 'e' };
function normalise(text) {
  let s = String(text || '').normalize('NFKD').replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff\u00ad]/g, '').toLowerCase();
  s = s.replace(/[\u2018\u2019]/g, "'");
  // "g.u.n" "g u n" "g-u-n" -> "gun"
  s = s.replace(/\b(?:[a-z][\s.\-_*+]){2,}[a-z]\b/g, (m) => m.replace(/[\s.\-_*+]/g, ''));
  return s;
}
function variants(text) {
  const base = normalise(text).replace(ALLOW, ' ');
  const leet = base.replace(/[01345788@$!|\u00a3]/g, (c) => LEET[c] || c);
  const squash = (x) => x.replace(/([a-z])\1{2,}/g, '$1');
  const squash2 = (x) => x.replace(/([a-z])\1{2,}/g, '$1$1');
  const set = new Set([base, leet, squash(base), squash(leet), squash2(base), squash2(leet)]);
  return [...set].map((v) => v.replace(/\s+/g, ' '));
}
function scanText(text) {
  const hits = new Map();
  for (const v of variants(text)) for (const [re, code, message] of RULES) if (!hits.has(code) && re.test(v)) hits.set(code, message);
  return [...hits].map(([code, message]) => ({ code, message }));
}

function urlsIn(text) {
  return (String(text || '').match(/(?:https?:\/\/|www\.)[^\s<>"']+/gi) || []).slice(0, 10);
}

/** moderateListing(input) -> { ok, fields: {title?, description?, price?, category?, link?}, reasons: [{field, code, message}], clean: {...} } */
function moderateListing(input, { maxActive } = {}) {
  const reasons = [], i = input || {};
  const title = String(i.title || '').replace(/\s+/g, ' ').trim(), description = String(i.description || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const bad = (field, code, message) => reasons.push({ field, code, message });
  if (title.length < 3 || title.length > 80) bad('title', 'title_length', 'Give your item a title of 3 to 80 characters.');
  if (description.length > 1000) bad('description', 'description_length', 'Keep the description under 1000 characters.');
  const cat = CATEGORIES.find((c) => c.id === i.category);
  if (!cat) bad('category', 'category', 'Pick a category.');
  const currency = String(i.currency || 'NGN').toUpperCase();
  if (!CURRENCIES.includes(currency)) bad('price', 'currency', 'Pick a currency from the list.');
  let price = null;
  if (i.price === '' || i.price == null) bad('price', 'price', 'Add a price (use 0 if it is free).');
  else { price = Number(i.price); if (!Number.isFinite(price) || price < 0 || price > 1e9) bad('price', 'price', 'Enter a price between 0 and 1,000,000,000.'); else price = Math.round(price * 100) / 100; }
  if (title && title === title.toUpperCase() && (title.match(/[A-Z]/g) || []).length >= 12) bad('title', 'shouting', 'Please do not write the whole title in capital letters.');
  if (/(.)\1{7,}/.test(title + description)) bad('title', 'spam_repeat', 'That text looks like spam (repeated characters).');

  for (const [field, text] of [['title', title], ['description', description]]) {
    for (const h of scanText(text)) { bad(field, h.code, h.message); }
  }
  // links inside the words must pass the same rules as the main link
  for (const raw of urlsIn(description)) {
    const c = checkLink(raw.replace(/^www\./i, 'https://www.').replace(/[.,;:!?)]+$/, ''));
    if (!c.ok) { bad('description', 'bad_link_in_text', 'A link in the description is not allowed: ' + c.reason); break; }
  }
  const link = checkLink(i.link, i.link_type);
  if (!link.ok) bad('link', 'bad_link', link.reason);
  const severe = [...new Set(reasons.filter((r) => SEVERE.has(r.code)).map((r) => r.code))];
  const seen = new Set(); const dedup = reasons.filter((r) => { const k = r.field + r.code + r.message; if (seen.has(k)) return false; seen.add(k); return true; });
  return { ok: dedup.length === 0, reasons: dedup, severe, clean: { title, description, category: cat && cat.id, currency, price, link: link.ok ? link.url : null, link_type: link.ok ? link.type : null } };
}

module.exports = { CATEGORIES, CURRENCIES, moderateListing, scanText, normalise, SEVERE };
