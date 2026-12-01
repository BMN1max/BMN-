#!/usr/bin/env node
/* Prints a new VAPID key pair for Web Push. Run once on your own computer: node notifications/tools/generate-vapid.js
   The PUBLIC key goes in Render as VAPID_PUBLIC_KEY (the site fetches it from /api/push/public-key; it is not secret).
   The PRIVATE key goes ONLY in Render as VAPID_PRIVATE_KEY. Never put it in index.html, GitHub or a chat. */
const { generateVapidKeys } = require('../server/webpush');
const k = generateVapidKeys();
console.log('VAPID_PUBLIC_KEY=' + k.publicKey);
console.log('VAPID_PRIVATE_KEY=' + k.privateKey);
console.log('VAPID_SUBJECT=mailto:YOUR-REAL-EMAIL@YOUR-DOMAIN');
console.log('PUSH_WORKER_ENABLED=true');
console.error('\nKeep the private key secret. If it leaks, generate a new pair and ask every device to re-subscribe (they do so automatically on the next app open).');
