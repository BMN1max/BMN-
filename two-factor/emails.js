'use strict';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shell = (title, body) => '<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:460px;margin:0 auto;padding:24px;color:#111"><h2 style="margin:0 0 12px">' + esc(title) + '</h2>' + body + '<p style="margin-top:24px;font-size:12px;color:#666">BMN Community security</p></div>';
const WHY = { signup: ['Verify your email for BMN', 'Use this code to finish creating your BMN account.'], login: ['Your BMN sign-in code', 'Use this code to finish signing in to BMN.'], enable: ['Turn on two-step verification', 'Use this code to turn on two-step verification for your BMN account.'], disable: ['Turn off two-step verification', 'Use this code to turn off two-step verification for your BMN account.'] };
function codeEmail(purpose, code, minutes = 10) {
  const [subject, lead] = WHY[purpose] || WHY.login;
  const text = lead + '\n\nYour code: ' + code + '\n\nIt works for ' + minutes + ' minutes. ' + (purpose === 'signup' ? 'If you did not ask for it, someone typed your email by mistake: just ignore this email.' : 'If you did not ask for it, someone may know your password: change it and ignore this email.') + ' Never share this code. BMN will never ask you for it.';
  return { subject: subject + ': ' + code, text, html: shell(subject, '<p>' + esc(lead) + '</p><p style="font-size:34px;letter-spacing:8px;font-weight:700;margin:18px 0">' + esc(code) + '</p><p>It works for ' + minutes + ' minutes. Never share this code. BMN will never ask you for it.</p><p style="color:#666">If you did not ask for it, someone may know your password. Change it and ignore this email.</p>') };
}
function alertEmail({ when, device, ip }) {
  const t = 'New sign-in to your BMN account';
  const lines = ['When: ' + when, 'Device: ' + device, ip ? 'Network address: ' + ip : ''].filter(Boolean);
  return { subject: t, text: t + '\n\n' + lines.join('\n') + '\n\nIf this was you, you do not need to do anything. If it was not you, change your password now and turn on two-step verification in Settings.', html: shell(t, '<p>' + lines.map(esc).join('<br>') + '</p><p>If this was you, you do not need to do anything.</p><p><strong>If it was not you</strong>, change your password now and turn on two-step verification in Settings.</p>') };
}
const deviceLabel = (ua) => { ua = String(ua || ''); const os = /iPhone|iPad/i.test(ua) ? 'iPhone or iPad' : /Android/i.test(ua) ? 'Android phone' : /Windows/i.test(ua) ? 'Windows computer' : /Macintosh/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux computer' : 'Unknown device'; const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser'; return os + ' · ' + br; };
module.exports = { codeEmail, alertEmail, deviceLabel };
