import path from 'node:path';
import { ChannelType, ChannelFlags } from 'discord.js';
import { login, fetchChannel, parseArgs, die, makeCode, readJson, getAllThreads, scanMessages, deleteItems, sleep } from '../src/lib.mjs';

const args = parseArgs();
const cfg = readJson(path.resolve(args.targets && args.targets !== true ? args.targets : 'targets.json'));
if (!cfg) die('No existe targets.json (copia targets.example.json).');
const forumIds = [...new Set((cfg.forums || []).map(String))];
const channelIds = [...new Set((cfg.channels || []).map(String))];
if (!forumIds.length && !channelIds.length) die('targets.json no tiene foros ni canales.');
const includePinned = cfg.includePinned === true;
const maxScan = Number(cfg.maxScan || 100000);

const client = await login();
const isForum = (c) => c.type === ChannelType.GuildForum || c.type === ChannelType.GuildMedia;

const forums = [], channels = [];
for (const id of forumIds) {
  const c = await fetchChannel(client, id);
  if (!isForum(c)) die(`${id} (#${c.name}) está en "forums" pero no es un foro.`);
  forums.push(c);
}
for (const id of channelIds) {
  const c = await fetchChannel(client, id);
  if (isForum(c)) die(`${id} (#${c.name}) está en "channels" pero es un foro.`);
  if (!c.messages) die(`${id} (#${c.name}) no admite mensajes.`);
  channels.push(c);
}

const plan = { threads: [], messages: [] };
for (const f of forums) {
  const all = await getAllThreads(f);
  const threads = all.filter((t) => includePinned || !t.flags?.has(ChannelFlags.Pinned));
  threads.forEach((t) => plan.threads.push(t));
  console.log(`Foro #${f.name}: ${threads.length} publicaciones a eliminar`);
}
for (const c of channels) {
  const { items } = await scanMessages(c, { maxScan, includePinned });
  plan.messages.push({ channel: c, items });
  console.log(`Canal #${c.name}: ${items.length} mensajes a eliminar`);
}

const code = makeCode('TARGETS', [
  ...plan.threads.map((t) => `F:${t.id}`),
  ...plan.messages.flatMap((m) => m.items.map((i) => `M:${m.channel.id}:${i.id}`)),
]);
if (!args.confirm) {
  console.log(`\nCódigo de confirmación: ${code}`);
  console.log(`Ejecuta: npm run targets -- --confirm "${code}"`);
  await client.destroy(); process.exit(0);
}
if (args.confirm !== code) die(`Código incorrecto o el contenido cambió. Código actual: ${code}`);

let ok = 0, fail = 0;
for (const t of plan.threads) {
  try { await t.delete('purge-targets'); ok++; } catch { fail++; }
  await sleep(400);
}
for (const { channel, items } of plan.messages) {
  console.log(`\nBorrando mensajes de #${channel.name}...`);
  const r = await deleteItems(channel, items);
  ok += r.ok; fail += r.fail;
}
console.log(`\nResumen: eliminados ${ok}, fallos ${fail}.`);
await client.destroy();
