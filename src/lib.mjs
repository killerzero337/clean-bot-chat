import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Client, GatewayIntentBits, Events } from 'discord.js';

export const DAY14 = 14 * 24 * 60 * 60 * 1000 - 60 * 60 * 1000;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function die(msg) {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
}

export function loadEnv() {
  const p = path.resolve('.env');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[a.slice(2)] = true;
      else { out[a.slice(2)] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

export async function login({ messageContent = false } = {}) {
  loadEnv();
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) die('Falta DISCORD_BOT_TOKEN en el archivo .env');
  const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages];
  if (messageContent) intents.push(GatewayIntentBits.MessageContent);
  const client = new Client({ intents });
  try {
    await client.login(token);
  } catch (e) {
    die(`No se pudo iniciar sesión: ${e.message}` +
      (messageContent ? '\n  (activa "Message Content Intent" en Developer Portal → Bot)' : ''));
  }
  if (!client.isReady()) await new Promise((r) => client.once(Events.ClientReady, r));
  return client;
}

export async function fetchChannel(client, id) {
  try {
    const ch = await client.channels.fetch(id);
    if (!ch) die(`El canal ${id} no existe.`);
    return ch;
  } catch (e) {
    die(`No se pudo acceder al canal ${id}: [${e.code}] ${e.message}`);
  }
}

export function makeCode(prefix, parts) {
  const h = crypto.createHash('sha256').update([...parts].map(String).sort().join('|')).digest('hex');
  return `${prefix}-${h.slice(0, 8).toUpperCase()}`;
}

export function readJson(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}
export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

export async function scanMessages(channel, { maxScan = 5000, contains, authorId, includePinned = false } = {}) {
  const items = [];
  const needle = contains ? String(contains).toLowerCase() : null;
  let scanned = 0;
  let before;
  while (scanned < maxScan) {
    const batch = await channel.messages.fetch({ limit: Math.min(100, maxScan - scanned), ...(before ? { before } : {}) });
    if (!batch.size) break;
    for (const m of batch.values()) {
      scanned++;
      if (m.pinned && !includePinned) continue;
      if (authorId && m.author?.id !== authorId) continue;
      if (needle && !(m.content || '').toLowerCase().includes(needle)) continue;
      items.push({
        id: m.id,
        ts: m.createdTimestamp,
        author: m.author?.username ?? '?',
        content: (m.content || '').replace(/\s+/g, ' ').slice(0, 80),
      });
    }
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  return { items, scanned };
}

export function splitByAge(items, now = Date.now()) {
  return {
    recent: items.filter((i) => now - i.ts < DAY14),
    old: items.filter((i) => now - i.ts >= DAY14),
  };
}

export async function deleteItems(channel, items, onDeleted = () => {}) {
  const { recent, old } = splitByAge(items);
  let ok = 0, fail = 0;

  for (let i = 0; i < recent.length; i += 100) {
    const chunk = recent.slice(i, i + 100).map((x) => x.id);
    try {
      if (chunk.length === 1) await channel.messages.delete(chunk[0]);
      else await channel.bulkDelete(chunk, true);
      ok += chunk.length;
      onDeleted(chunk);
    } catch {
      for (const id of chunk) {
        try { await channel.messages.delete(id); ok++; onDeleted([id]); } catch { fail++; }
      }
    }
    process.stdout.write(`\r  borrados: ${ok}  fallos: ${fail}   `);
  }
  for (const it of old) {
    try { await channel.messages.delete(it.id); ok++; onDeleted([it.id]); } catch { fail++; }
    process.stdout.write(`\r  borrados: ${ok}  fallos: ${fail}   `);
    await sleep(350);
  }
  process.stdout.write('\n');
  return { ok, fail };
}

export async function getAllThreads(forum) {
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

export function printPreview(items, scanned) {
  const { recent, old } = splitByAge(items);
  console.log(`Escaneados: ${scanned}`);
  console.log(`A eliminar: ${items.length}  (rápidos <14d: ${recent.length} | lentos >14d: ${old.length})`);
  for (const it of items.slice(0, 5)) {
    console.log(`  · ${new Date(it.ts).toISOString()} ${it.author}: ${it.content}`);
  }
  if (items.length > 5) console.log(`  ... y ${items.length - 5} más`);
}
