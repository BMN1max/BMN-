
require('dotenv').config();
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { Server } = require('socket.io');
const Stripe = require('stripe');
const { supabaseAdmin, verifyAccessToken, requireUser } = require('./supabase');
const mediaRouter = require('./routes/media');
const b2MediaRouter = require('./routes/b2-media');
const tipsRouter = require('./routes/tips');

const app = express();
const server = http.createServer(app);
// The two official BMN sites are always allowed (the official domain and the legacy one that redirects to it), so a missing entry in the
// ALLOWED_ORIGINS setting can never lock the app out of its own API (push notifications, 2FA, uploads, messaging all call this API).
// ALLOWED_ORIGINS / PUBLIC_SITE_URL still add any extra origin (a preview site, a local test).
const OFFICIAL_ORIGINS = ['https://bmn.us.mw', 'https://bmnng.vercel.app'];
const allowedOrigins = new Set(OFFICIAL_ORIGINS.concat((process.env.ALLOWED_ORIGINS || process.env.PUBLIC_SITE_URL || '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean)));
const corsOrigin = (origin, callback) => {
  if (!origin || allowedOrigins.has(origin)) return callback(null, true);
  return callback(new Error('Origin is not allowed by BMN API CORS policy.'));
};

app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: corsOrigin, methods: ['GET', 'HEAD', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'Stripe-Signature', 'X-BMN-Device', 'X-BMN-2FA'] }));

// Stripe webhook must receive the exact raw body for signature verification.
app.post('/api/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
  if (!process.env.STRIPE_WEBHOOK_SECRET || !process.env.STRIPE_SECRET_KEY) return res.status(503).send('Stripe webhook is not configured.');
  let event;
  try {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET);
  } catch (error) {
    console.warn('Stripe webhook signature rejected:', error.message);
    return res.status(400).send('Invalid Stripe signature.');
  }
  try {
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      if (session.payment_status === 'paid') {
        const creatorId = session.metadata?.creator_user_id || session.payment_intent?.metadata?.creator_user_id;
        const senderId = session.metadata?.sender_user_id || session.payment_intent?.metadata?.sender_user_id;
        if (creatorId && senderId) {
          const { error } = await supabaseAdmin.from('creator_tips').upsert({
            stripe_checkout_session_id: session.id,
            sender_user_id: senderId,
            creator_user_id: creatorId,
            amount_total: session.amount_total,
            currency: session.currency,
            payment_status: 'paid',
            paid_at: new Date().toISOString()
          }, { onConflict: 'stripe_checkout_session_id' });
          if (error) throw error;
        }
      }
    }
    return res.json({ received: true });
  } catch (error) {
    console.error('Stripe webhook persistence failed:', error.message);
    return res.status(500).send('Webhook persistence failed.');
  }
});

app.use(express.json({ limit: '1mb' }));
app.get('/health', (_req, res) => res.json({ ok: true, service: 'bmn-community-api' }));

// Separate rate limits for media. Upload setup/diagnostics are rare, sensitive actions.
// Playback (/api/media/play) is hit once per video load while scrolling the feed, and many
// phones share one carrier IP, so it gets a much larger allowance. Both are env-tunable.
const limitFromEnv = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
};
const mediaUploadLimiter = rateLimit({
  windowMs: 60_000,
  limit: limitFromEnv('MEDIA_UPLOAD_RATE_LIMIT', 30),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many upload requests. Wait a minute and try again.' }
});
const mediaPlaybackLimiter = rateLimit({
  windowMs: 60_000,
  limit: limitFromEnv('MEDIA_PLAY_RATE_LIMIT', 1200),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many video requests. Please slow down.' }
});
// Two-step verification by email code (/api/2fa/*). Off and harmless until TWO_FACTOR_SECRET, RESEND_API_KEY and MAIL_FROM are set (see two-factor/README.md).
// twoFactorGuard only affects accounts that switched two-step on, and only on requests that change something.
let twoFactorGuard = (_req, _res, next) => next();
let twoFactor = null;
try {
  const { createTwoFactor } = require('./two-factor');
  twoFactor = createTwoFactor({ express, supabaseAdmin, requireUser, rateLimit });
  twoFactorGuard = twoFactor.guard;
  app.use('/api/2fa', twoFactor.router);
  if (twoFactor.signupRouter) app.use('/api/signup', twoFactor.signupRouter);
} catch (error) {
  console.error('Two-step verification was not mounted:', error.message);
}
app.use('/api/media', twoFactorGuard, (req, res, next) => (
  req.path === '/play' ? mediaPlaybackLimiter(req, res, next) : mediaUploadLimiter(req, res, next)
), mediaRouter);
// Backblaze B2 is mounted separately so it can be configured and tested without changing R2 playback.
app.use('/api/media-b2', twoFactorGuard, (req, res, next) => (
  req.path === '/play' ? mediaPlaybackLimiter(req, res, next) : mediaUploadLimiter(req, res, next)
), b2MediaRouter);
app.use('/api/monetization', twoFactorGuard, rateLimit({ windowMs: 60_000, limit: 8, standardHeaders: true, legacyHeaders: false }), tipsRouter);
// Shop (/api/shop/*): listings with a link, price and photo; automatic checks on words, links and (optionally) photos before anything goes live.
// Mounted defensively. Until shop/001_shop.up.sql has been applied (needs the owner's approval) every route answers 503 "opening soon".
let shop = null;
try {
  const { createShop } = require('./shop');
  shop = createShop({ express, supabaseAdmin, requireUser, rateLimit });
  app.use('/api/shop', twoFactorGuard, shop.router);
  shop.start();
} catch (error) {
  console.error('Shop was not mounted:', error.message);
}
// Platform Intelligence (moderation, account protection, verification checks, owner console).
// Mounted defensively: if it cannot start, the rest of the API keeps running. Every automated feature is controlled by
// database feature flags that are OFF until the owner switches them on in the Intelligence console.
let platformIntelligence = null;
try {
  const { createPlatformIntelligence } = require('./platform-intelligence/server');
  platformIntelligence = createPlatformIntelligence({ express, supabaseAdmin, requireUser, rateLimit });
  app.use('/api/pi', platformIntelligence.router);
} catch (error) {
  console.error('Platform Intelligence was not mounted:', error.message);
}
// Notifications / Web Push (/api/push/*). Mounted defensively like Platform Intelligence. With no VAPID keys in the environment it
// only answers { enabled:false } and never starts a worker; delivery starts only when PUSH_WORKER_ENABLED=true.
let notifications = null;
try {
  const { createNotifications } = require('./notifications/server');
  notifications = createNotifications({ express, supabaseAdmin, requireUser, rateLimit });
  app.use('/api/push', notifications.router);
} catch (error) {
  console.error('Notifications / push was not mounted:', error.message);
}
// AI Companion (/api/companion/*). Mounted defensively like the modules above. It answers "not available yet" until COMPANION_ENABLED=true
// and a provider is configured (see ai-companion/README.md). Private conversations: separate tables, never read by Platform Intelligence.
let companion = null;
try {
  const { createCompanion } = require('./ai-companion/server');
  companion = createCompanion({ express, supabaseAdmin, requireUser, rateLimit });
  app.use('/api/companion', companion.router);
} catch (error) {
  console.error('AI Companion was not mounted:', error.message);
}
app.use((error, _req, res, _next) => {
  if (error.message?.includes('CORS policy')) return res.status(403).json({ error: 'This origin is not allowed.' });
  console.error('API error:', error.message);
  return res.status(500).json({ error: 'Unexpected server error.' });
});

const io = new Server(server, {
  cors: { origin: corsOrigin, methods: ['GET', 'POST'] },
  maxHttpBufferSize: 1e6,
  pingTimeout: 20000,
  pingInterval: 25000
});

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.accessToken;
    if (!token || typeof token !== 'string') return next(new Error('Authentication required.'));
    const user = await verifyAccessToken(token);
    if (!user) return next(new Error('Session is invalid or expired.'));
    socket.data.user = { id: user.id };
    return next();
  } catch (_error) {
    return next(new Error('Could not authenticate this connection.'));
  }
});

io.on('connection', socket => {
  const senderId = socket.data.user.id;
  socket.join(`user:${senderId}`);
  const recentMessages = [];

  socket.on('send_direct_message', async (payload = {}, acknowledge = () => {}) => {
    try {
      const now = Date.now();
      while (recentMessages.length && now - recentMessages[0] > 60_000) recentMessages.shift();
      if (recentMessages.length >= 30) return acknowledge({ ok: false, error: 'Message rate limit reached. Try again shortly.' });
      recentMessages.push(now);

      const recipientId = String(payload.receiver_id || payload.recipient_id || '');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recipientId)) {
        return acknowledge({ ok: false, error: 'Choose a valid recipient.' });
      }
      let content;
      if (payload.message_type === 'media_card') {
        const videoId = String(payload.content?.video_id || '');
        if (!videoId || videoId.length > 120) return acknowledge({ ok: false, error: 'A valid post ID is required.' });
        const { data: post, error: postError } = await supabaseAdmin.from('posts').select('id,user_id,content,created_at').eq('id', videoId).maybeSingle();
        if (postError) throw postError;
        if (!post) return acknowledge({ ok: false, error: 'That post is no longer available.' });
        const link = `${process.env.PUBLIC_SITE_URL || ''}/#post-${encodeURIComponent(post.id)}`;
        content = `🎬 Shared a BMN Community post${post.content ? ': ' + String(post.content).slice(0, 180) : ''}\n${link}`;
      } else {
        content = String(payload.content || '').trim();
      }
      if (!content || content.length > 2000) return acknowledge({ ok: false, error: 'Messages must contain 1–2000 characters.' });
      const { data: recipient, error: recipientError } = await supabaseAdmin.from('profiles').select('id').eq('id', recipientId).maybeSingle();
      if (recipientError) throw recipientError;
      if (!recipient) return acknowledge({ ok: false, error: 'Recipient not found.' });

      const { data: saved, error: saveError } = await supabaseAdmin.from('messages')
        .insert({ sender_id: senderId, recipient_id: recipientId, content })
        .select('id,sender_id,recipient_id,content,created_at,read_at').single();
      if (saveError) throw saveError;
      io.to(`user:${recipientId}`).emit('receive_direct_message', saved);
      socket.emit('message_saved', saved);
      return acknowledge({ ok: true, message: saved });
    } catch (error) {
      console.error('Socket message failed:', error.message);
      return acknowledge({ ok: false, error: 'Message could not be saved.' });
    }
  });
});

const port = Number(process.env.PORT || 4000);
server.listen(port, () => console.log(`BMN Community API and Socket.IO listening on port ${port}`));

// Optional in-process Platform Intelligence worker. Off unless PI_WORKER_ENABLED=true (or run worker-main.js as a Render Background Worker instead).
if (platformIntelligence && process.env.PI_WORKER_ENABLED === 'true') {
  const handle = platformIntelligence.worker.start();
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => handle.stop());
  console.log('Platform Intelligence worker started in-process.');
}

// Stop the push worker cleanly when Render restarts or redeploys the service.
if (notifications && notifications.worker) {
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => notifications.worker.stop());
}
