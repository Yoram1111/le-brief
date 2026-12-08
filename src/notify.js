// Notifications push (Web Push / VAPID), newsletter quotidienne et veille des événements majeurs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as webpush from 'web-push';
import nodemailer from 'nodemailer';
import { CATEGORIES, config } from './config.js';
import { db, kv } from './db.js';
import { collect } from './feeds.js';
import { clusterItems } from './cluster.js';
import { log } from './util.js';

// --- Web Push ---------------------------------------------------------------
const vapidFile = path.join(config.dataDir, 'vapid.json');
let vapid;
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  vapid = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
} else if (fs.existsSync(vapidFile)) {
  vapid = JSON.parse(fs.readFileSync(vapidFile, 'utf8'));
} else {
  vapid = webpush.generateVAPIDKeys();
  fs.writeFileSync(vapidFile, JSON.stringify(vapid), { mode: 0o600 });
}
webpush.setVapidDetails(config.vapidSubject, vapid.publicKey, vapid.privateKey);
export const vapidPublicKey = vapid.publicKey;

export function savePushSubscription(sub) {
  if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('Abonnement invalide');
  db.prepare(`INSERT INTO push_subscriptions(endpoint, data, created_at) VALUES(?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET data = excluded.data`).run(sub.endpoint, JSON.stringify(sub), new Date().toISOString());
}
export function removePushSubscription(endpoint) {
  db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(String(endpoint || ''));
}

export async function pushAll(payload) {
  const subs = db.prepare('SELECT endpoint, data FROM push_subscriptions').all();
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(JSON.parse(s.data), JSON.stringify(payload), { TTL: 6 * 3600 });
      sent++;
    } catch (e) {
      if ([404, 410].includes(e.statusCode)) removePushSubscription(s.endpoint);
    }
  }));
  if (subs.length) log(`Push « ${payload.title} » : ${sent}/${subs.length}`);
}

// --- Newsletter -------------------------------------------------------------
let transport = null;
export const mailEnabled = () => Boolean(config.smtp.url);
function mailer() {
  if (!transport && config.smtp.url) transport = nodemailer.createTransport(config.smtp.url);
  return transport;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function subscribe(email) {
  const clean = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(clean)) throw new Error('Adresse e-mail invalide');
  const existing = db.prepare('SELECT token, confirmed FROM subscribers WHERE email = ?').get(clean);
  const token = existing?.token || crypto.randomBytes(18).toString('base64url');
  if (!existing) db.prepare('INSERT INTO subscribers(email, token, confirmed, created_at) VALUES(?, ?, 0, ?)').run(clean, token, new Date().toISOString());
  if (existing?.confirmed) return { status: 'deja-inscrit' };
  if (!mailEnabled()) return { status: 'enregistre-sans-envoi' };
  // Double opt-in : l'inscription n'est active qu'après confirmation.
  const link = `${config.publicUrl}/api/newsletter/confirm?token=${token}`;
  await mailer().sendMail({
    from: config.smtp.from, to: clean, subject: 'Confirmez votre inscription au Brief de 7h',
    html: `<p>Bonjour,</p><p>Pour recevoir chaque matin <strong>Le Brief de 7h</strong>, confirmez votre adresse :</p><p><a href="${link}">Confirmer mon inscription</a></p><p>Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.</p>`,
  });
  return { status: 'confirmation-envoyee' };
}

export function confirm(token) {
  return db.prepare('UPDATE subscribers SET confirmed = 1 WHERE token = ?').run(String(token || '')).changes > 0;
}
export function unsubscribe(token) {
  return db.prepare('DELETE FROM subscribers WHERE token = ?').run(String(token || '')).changes > 0;
}

function newsletterHtml(edition, stories, token) {
  const byId = new Map(stories.map((s) => [s.id, s]));
  const L = edition.layout;
  const item = (s) => `<tr><td style="padding:14px 0;border-top:1px solid #e3dccd">
    <div style="font:600 11px/1.4 Helvetica,Arial;letter-spacing:.08em;text-transform:uppercase;color:#a6301c">${esc(CATEGORIES.find((c) => c.slug === s.category)?.short)}</div>
    <a href="${config.publicUrl}/article/${s.id}" style="font:700 20px/1.25 Georgia,serif;color:#16130f;text-decoration:none">${esc(s.title)}</a>
    <p style="font:16px/1.5 Georgia,serif;color:#3b352d;margin:6px 0 0">${esc(s.dek)}</p></td></tr>`;
  const ids = [L.lead, ...L.top5, ...L.briefing.ia.slice(0, 2), ...L.briefing.eco.slice(0, 2)];
  const date = new Date(`${edition.date}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#f5f0e6"><table role="presentation" width="100%"><tr><td align="center">
  <table role="presentation" width="600" style="max-width:600px;background:#fbf8f2;padding:28px">
  <tr><td style="text-align:center;border-bottom:3px double #16130f;padding-bottom:14px">
    <div style="font:800 40px/1 Georgia,serif;color:#16130f;letter-spacing:-.02em">Le Brief</div>
    <div style="font:12px/1.6 Helvetica,Arial;color:#6b6358;text-transform:uppercase;letter-spacing:.1em">${esc(date)} · Le Briefing de 7h</div></td></tr>
  <tr><td style="padding:18px 0"><div style="font:700 13px Helvetica,Arial;text-transform:uppercase;letter-spacing:.08em">Ce qu'il faut retenir</div>
  <ul style="font:16px/1.5 Georgia,serif;color:#16130f;padding-left:18px">${L.keyPoints.map((k) => `<li style="margin:6px 0">${esc(k)}</li>`).join('')}</ul></td></tr>
  ${ids.map((id) => byId.get(id)).filter(Boolean).map(item).join('')}
  <tr><td style="padding-top:22px;font:13px/1.6 Helvetica,Arial;color:#6b6358;text-align:center">
    <a href="${config.publicUrl}/briefing" style="color:#a6301c">Lire le briefing complet</a> · Résumés établis à partir des sources citées sur le site.<br>
    <a href="${config.publicUrl}/api/newsletter/unsubscribe?token=${token}" style="color:#6b6358">Se désinscrire</a></td></tr>
  </table></td></tr></table></body></html>`;
}

export async function sendNewsletter(edition, stories) {
  if (!mailEnabled()) return;
  const subs = db.prepare('SELECT email, token FROM subscribers WHERE confirmed = 1').all();
  for (const s of subs) {
    try {
      await mailer().sendMail({
        from: config.smtp.from, to: s.email,
        subject: `Le Brief de 7h — ${stories.find((x) => x.id === edition.layout.lead)?.title || 'L\'essentiel du jour'}`,
        html: newsletterHtml(edition, stories, s.token),
        headers: { 'List-Unsubscribe': `<${config.publicUrl}/api/newsletter/unsubscribe?token=${s.token}>` },
      });
    } catch (e) {
      log('Newsletter : envoi impossible à', s.email.replace(/(.).+@/, '$1…@'), e.message);
    }
  }
  if (subs.length) log(`Newsletter envoyée à ${subs.length} abonné(s).`);
}

// --- Veille des événements majeurs -----------------------------------------
/**
 * Toutes les 30 minutes : relit les flux « une » et déclenche une alerte quand un même
 * événement est repris par au moins 4 rédactions différentes en moins de 3 heures.
 */
export async function watchMajorEvents() {
  const { items } = await collect({ onlyUne: true });
  const recent = items.filter((i) => i.publishedAt && Date.now() - new Date(i.publishedAt).getTime() < 3 * 3600e3);
  const clusters = clusterItems(recent).filter((c) => c.sources.length >= 4);
  const alerted = new Set(kv.get('alertedItems')?.value || []);
  for (const c of clusters) {
    const lead = c.members.find((m) => m.lang === 'fr') || c.lead;
    const id = c.members.map((m) => m.id).sort()[0];
    const known = c.members.some((m) => alerted.has(m.id));
    c.members.forEach((m) => alerted.add(m.id));
    if (known) continue;
    db.prepare('INSERT INTO alerts(id, title, url, sources, source_count, created_at) VALUES(?, ?, ?, ?, ?, ?)')
      .run(id, lead.title, lead.url, JSON.stringify(c.sources), c.sources.length, new Date().toISOString());
    log('Alerte événement majeur :', lead.title);
    await pushAll({ title: 'Le Brief — Alerte', body: `${lead.title} (${c.sources.length} rédactions)`, url: lead.url, tag: `alerte-${id}` });
  }
  kv.set('alertedItems', [...alerted].slice(-3000));
}

export function recentAlerts(hours = 12) {
  const since = new Date(Date.now() - hours * 3600e3).toISOString();
  return db.prepare('SELECT * FROM alerts WHERE created_at >= ? ORDER BY created_at DESC LIMIT 3').all(since)
    .map((a) => ({ ...a, sources: JSON.parse(a.sources) }));
}
