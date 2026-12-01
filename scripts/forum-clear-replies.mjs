#!/usr/bin/env node
// forum-clear-replies.mjs
// Lee targets.json y limpia, en una sola pasada y con un único código de confirmación:
//   "forums":   borra las RESPUESTAS de cada publicación y conserva el foro, cada
//               publicación (hilo) y su primer mensaje (título + imagen).
//   "channels": canales de texto normales; borra TODOS sus mensajes y conserva el canal.
//
// Uso:
//   node scripts/forum-clear-replies.mjs                       -> vista previa (no borra nada)
//   node scripts/forum-clear-replies.mjs --confirm "CLEAR-XXXXXXXX"
//
// Opciones:
//   --targets ruta.json   archivo de objetivos (por defecto ./targets.json)
//   --include-pinned      también borra respuestas fijadas (por defecto se conservan)
//   --concurrency N       publicaciones en paralelo al borrar (1-8, por defecto 4)
//   --only-forum ID       procesa solo ese foro de la lista (ignora los canales)
//   --only-channel ID     procesa solo ese canal de la lista (ignora los foros)

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Client, GatewayIntentBits, ChannelType, PermissionFlagsBits, Events } from 'discord.js';

const DAY14 = 14 * 24 * 60 * 60 * 1000 - 60 * 60 * 1000; // margen de 1 h
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const die = (msg) => { console.error(`\n✖ ${msg}`); process.exit(1); };

// ---------- argumentos ----------
const argv = process.argv.slice(2);
const getArg = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const hasFlag = (name) => argv.includes(`--${name}`);

const targetsPath = path.resolve(getArg('targets') || 'targets.json');
const confirmCode = getArg('confirm');
const onlyForum = getArg('only-forum');
const onlyChannel = getArg('only-channel');

// ---------- .env (sin dependencias extra) ----------
function loadEnv() {
  const p = path.resolve('.env');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();
const token = process.env.DISCORD_BOT_TOKEN;
if (!token) die('Falta DISCORD_BOT_TOKEN en el archivo .env');

// ---------- targets.json ----------
if (!fs.existsSync(targetsPath)) die(`No existe ${targetsPath}`);
let cfg;
try { cfg = JSON.parse(fs.readFileSync(targetsPath, 'utf8')); }
catch (e) { die(`targets.json no es un JSON válido: ${e.message}`); }

let forumIds = [...new Set((cfg.forums || []).map(String))];
let channelIds = [...new Set((cfg.channels || []).map(String))];
if (onlyForum) { forumIds = forumIds.filter((id) => id === String(onlyForum)); channelIds = []; }
if (onlyChannel) { channelIds = channelIds.filter((id) => id === String(onlyChannel)); forumIds = []; }
if (!forumIds.length && !channelIds.length) die('No hay nada que procesar: revisa "forums" y "channels" en targets.json (o --only-forum / --only-channel no coinciden).');
const includePinned = hasFlag('include-pinned') || cfg.includePinned === true;
const maxScan = Number(cfg.maxScan || 100000);

// ---------- helpers de Discord ----------
async function getAllThreads(forum) {
  const map = new Map();
  const active = await forum.threads.fetchActive();
  for (const t of active.threads.values()) map.set(t.id, t);

  let before;
  while (true) {
    const res = await forum.threads.fetchArchived({ type: 'public', limit: 100, ...(before ? { before } : {}) });
    for (const t of res.threads.values()) map.set(t.id, t);
    if (!res.hasMore || !res.threads.size) break;
    before = res.threads.last();
  }
  return [...map.values()];
}

// Devuelve las respuestas borrables de un hilo. El primer mensaje de un hilo de foro
// tiene el mismo ID que el hilo: ese NUNCA se toca.
async function scanThread(thread) {
  const replies = [];
  let starterFound = false;
  let before;
  while (true) {
    const batch = await thread.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch.size) break;
    for (const m of batch.values()) {
      if (m.id === thread.id) { starterFound = true; continue; }
      if (m.pinned && !includePinned) continue;
      replies.push({ id: m.id, ts: m.createdTimestamp });
    }
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  return { replies, starterFound };
}

// Canal de texto normal: todos los mensajes son borrables (no hay primer mensaje que proteger).
async function scanChannel(channel) {
  const items = [];
  let before;
  while (items.length < maxScan) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch.size) break;
    for (const m of batch.values()) {
      if (m.pinned && !includePinned) continue;
      items.push({ id: m.id, ts: m.createdTimestamp });
    }
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  return items;
}

async function deleteReplies(thread, replies, tick = () => {}) {
  const now = Date.now();
  const recent = replies.filter((r) => now - r.ts < DAY14).map((r) => r.id);
  const old = replies.filter((r) => now - r.ts >= DAY14).map((r) => r.id);
  let ok = 0, fail = 0;

  for (let i = 0; i < recent.length; i += 100) {
    const chunk = recent.slice(i, i + 100);
    try {
      if (chunk.length === 1) await thread.messages.delete(chunk[0]);
      else await thread.bulkDelete(chunk, true);
      ok += chunk.length; tick(chunk.length);
    } catch {
      for (const id of chunk) {
        try { await thread.messages.delete(id); ok++; tick(1); } catch { fail++; }
      }
    }
  }
  for (const id of old) {
    try { await thread.messages.delete(id); ok++; tick(1); } catch { fail++; }
  }
  return { ok, fail };
}

// ---------- main ----------
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
await client.login(token);
await new Promise((r) => (client.isReady() ? r() : client.once(Events.ClientReady, r)));

const plan = []; // { forum, thread, replies }
const warnings = [];

console.log(`\nModo: ${confirmCode ? 'EJECUCIÓN' : 'VISTA PREVIA (no se borra nada)'}`);
console.log(`Fijados: ${includePinned ? 'se borran' : 'se conservan'}\n`);

// 1) Validar TODOS los foros antes de tocar nada
const forums = [];
for (const id of forumIds) {
  let ch;
  try { ch = await client.channels.fetch(id); }
  catch (e) { die(`No se pudo acceder a ${id}: [${e.code}] ${e.message}`); }
  if (!ch) die(`El canal ${id} no existe.`);
  if (ch.type !== ChannelType.GuildForum && ch.type !== ChannelType.GuildMedia)
    die(`El canal ${id} (#${ch.name}) no es un foro.`);
  const perms = ch.permissionsFor(ch.guild.members.me);
  const need = [
    ['ViewChannel', PermissionFlagsBits.ViewChannel],
    ['ReadMessageHistory', PermissionFlagsBits.ReadMessageHistory],
    ['ManageMessages', PermissionFlagsBits.ManageMessages],
    ['ManageThreads', PermissionFlagsBits.ManageThreads],
  ].filter(([, f]) => !perms?.has(f)).map(([n]) => n);
  if (need.length) die(`Al bot le faltan permisos en #${ch.name} (${id}): ${need.join(', ')}`);
  forums.push(ch);
}

const textChannels = [];
for (const id of channelIds) {
  let ch;
  try { ch = await client.channels.fetch(id); }
  catch (e) { die(`No se pudo acceder a ${id}: [${e.code}] ${e.message}`); }
  if (!ch) die(`El canal ${id} no existe.`);
  if (ch.type === ChannelType.GuildForum || ch.type === ChannelType.GuildMedia)
    die(`${id} (#${ch.name}) está en "channels" pero es un foro: ponlo en "forums".`);
  if (!ch.messages) die(`${id} (#${ch.name}) no admite mensajes.`);
  const perms = ch.permissionsFor(ch.guild.members.me);
  const need = [
    ['ViewChannel', PermissionFlagsBits.ViewChannel],
    ['ReadMessageHistory', PermissionFlagsBits.ReadMessageHistory],
    ['ManageMessages', PermissionFlagsBits.ManageMessages],
  ].filter(([, f]) => !perms?.has(f)).map(([n]) => n);
  if (need.length) die(`Al bot le faltan permisos en #${ch.name} (${id}): ${need.join(', ')}`);
  textChannels.push(ch);
}

// 2) Escanear
for (const forum of forums) {
  console.log(`Foro #${forum.name}`);
  const threads = await getAllThreads(forum);
  let total = 0, withReplies = 0;
  for (const thread of threads) {
    try {
      const { replies, starterFound } = await scanThread(thread);
      if (!starterFound) {
        warnings.push(`Se omite "${thread.name}" (${thread.id}) en #${forum.name}: no se encontró su primer mensaje.`);
        continue;
      }
      if (replies.length) {
        plan.push({ label: `#${forum.name} / ${thread.name}`, thread, replies });
        total += replies.length;
        withReplies++;
        console.log(`   · ${thread.name}: ${replies.length} respuestas${thread.archived ? ' (archivada)' : ''}`);
      }
    } catch (e) {
      warnings.push(`No se pudo leer "${thread.name}" (${thread.id}): ${e.message}`);
    }
  }
  console.log(`   → ${threads.length} publicaciones, ${withReplies} con respuestas, ${total} mensajes a borrar\n`);
}

for (const ch of textChannels) {
  console.log(`Canal #${ch.name}`);
  try {
    const items = await scanChannel(ch);
    if (items.length) plan.push({ label: `#${ch.name}`, thread: ch, replies: items });
    console.log(`   → ${items.length} mensajes a borrar\n`);
  } catch (e) {
    warnings.push(`No se pudo leer #${ch.name} (${ch.id}): ${e.message}`);
  }
}

const grand = plan.reduce((n, p) => n + p.replies.length, 0);
const hash = crypto.createHash('sha256')
  .update(JSON.stringify(plan.flatMap((p) => p.replies.map((r) => `${p.thread.id}:${r.id}`)).sort()))
  .digest('hex').slice(0, 8).toUpperCase();
const code = `CLEAR-${hash}`;

if (warnings.length) { console.log('Avisos:'); warnings.forEach((w) => console.log(`  ! ${w}`)); console.log(); }
console.log(`Total a borrar: ${grand} mensajes en ${plan.length} destinos (publicaciones y canales).`);
console.log('Se conservan: los foros, las publicaciones con su primer mensaje y los propios canales de texto.');

if (!grand) { console.log('\nNada que borrar.'); await client.destroy(); process.exit(0); }

if (!confirmCode) {
  console.log(`\nCódigo de confirmación: ${code}`);
  console.log(`Para ejecutar: npm run clear-replies -- --confirm "${code}"`);
  await client.destroy();
  process.exit(0);
}

if (confirmCode !== code) {
  die(`Código inválido o el contenido cambió desde la vista previa.\nEl código actual es ${code}. Revisa la vista previa y repite.`);
}

// 3) Borrar. Discord limita las peticiones por canal, así que se procesan varias
// publicaciones a la vez (--concurrency N, por defecto 4, máximo 8). discord.js ya
// espera automáticamente cuando Discord pide frenar.
const concurrency = Math.max(1, Math.min(8, Number(getArg('concurrency')) || 4));
console.log(`\nBorrando con ${concurrency} destinos en paralelo...\n`);
plan.sort((a, b) => b.replies.length - a.replies.length); // las más grandes primero
let okTotal = 0, failTotal = 0, done = 0, next = 0, progress = 0;
const startedAt = Date.now();
const timer = setInterval(() => {
  const min = (Date.now() - startedAt) / 60000;
  const rate = progress / Math.max(min, 0.01);
  const left = grand - progress;
  const eta = rate > 0 ? Math.round(left / rate) : '?';
  console.log(`Progreso>>>${progress}/${grand} (${((progress / grand) * 100).toFixed(1)}%) · ${Math.round(rate)} msg/min · quedan ~${eta} min · destinos listos: ${done}/${plan.length}`);
}, 15000);

async function worker() {
  while (next < plan.length) {
    const { label, thread, replies } = plan[next++];
    const wasArchived = thread.archived;
    try {
      if (wasArchived) await thread.setArchived(false);
      const { ok, fail } = await deleteReplies(thread, replies, (n) => { progress += n; });
      okTotal += ok; failTotal += fail;
      console.log(`[${++done}/${plan.length}] ${label}: ${ok} borrados${fail ? `, ${fail} fallos` : ''}`);
    } catch (e) {
      failTotal += replies.length;
      console.log(`[${++done}/${plan.length}] ${label}: ERROR ${e.message}`);
    } finally {
      if (wasArchived) { try { await thread.setArchived(true); } catch {} }
    }
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
clearInterval(timer);

console.log(`\nListo. Borrados: ${okTotal} | Fallos: ${failTotal}`);
if (failTotal) console.log('Repite la vista previa para ver qué quedó pendiente.');
await client.destroy();
