// Synthetic messaging test data (TEST ONLY: never shipped, never sent to Supabase). Builds conversations for member A.
const { seed, U } = require('./seed.js');
const mins = m => new Date(Date.now() - m * 60000).toISOString();
let n = 0; const id = () => 'm0000000-0000-4000-8000-' + String(++n).padStart(12, '0');
const msg = (from, to, text, m, read) => ({ id: id(), sender_id: from, recipient_id: to, content: text, created_at: mins(m), read_at: read === false ? null : mins(Math.max(0, m - 1)), deleted_by_sender: false, deleted_by_recipient: false });
function conversations(opts = {}) {
  n = 0; const A = U.A, B = U.B, C = U.C, D = U.D, rows = [];
  const long = opts.long || 0;
  for (let i = 0; i < long; i++) rows.push(msg(i % 3 ? A : B, i % 3 ? B : A, 'Earlier message ' + (long - i) + (i % 5 === 0 ? ' with a longer line so the bubble wraps onto a second row to check the layout' : ''), 6000 + (long - i) * 7));
  rows.push(msg(B, A, 'Did you see the new clip?', 95), msg(A, B, 'Yes! The ending is great', 90), msg(B, A, 'Thanks, posting the next one tonight', 40), msg(B, A, 'Want to collab on Friday?', 26, false), msg(B, A, 'Let me know', 25, false));
  rows.push(msg(C, A, 'Sent you the notes', 1700), msg(A, C, 'Got them, thank you', 1650));
  rows.push(msg(D, A, 'Welcome to BMN', 4500), msg(A, D, 'Thanks!', 4490), msg(D, A, 'bmn-img:test/photo.jpg', 4400));
  return rows;
}
async function seedMessages(opts = {}) { const s = await seed({ extra: Object.assign({ messages: conversations(opts) }, opts.extra || {}) }); return s; }
module.exports = { seedMessages, conversations, U };
