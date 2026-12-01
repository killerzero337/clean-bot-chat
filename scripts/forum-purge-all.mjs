import { ChannelType, ChannelFlags } from 'discord.js';
import { login, parseArgs, die, makeCode, getAllThreads, sleep } from '../src/lib.mjs';

const args = parseArgs();
const guildId = args['guild-id'];
if (!guildId || guildId === true) die('Uso: npm run forum-all -- --guild-id ID [--category-id ID] [--exclude ID1,ID2] [--include-pinned] [--confirm "FORUMS-XXXXXXXX"]');
const exclude = new Set(String(args.exclude || '').split(',').filter(Boolean));
const includePinned = !!args['include-pinned'];

const client = await login();
let guild;
try { guild = await client.guilds.fetch(guildId); } catch (e) { die(`No se pudo acceder al servidor: [${e.code}] ${e.message}`); }
const channels = await guild.channels.fetch();
const forums = [...channels.values()].filter((c) => c &&
  (c.type === ChannelType.GuildForum || c.type === ChannelType.GuildMedia) &&
  !exclude.has(c.id) && (!args['category-id'] || c.parentId === args['category-id']));
if (!forums.length) die('No se encontraron foros con esos criterios.');

const plan = [];
for (const f of forums) {
  const all = await getAllThreads(f);
  const threads = all.filter((t) => includePinned || !t.flags?.has(ChannelFlags.Pinned));
  plan.push({ forum: f, threads });
  console.log(`  · #${f.name} (${f.id}): ${threads.length} publicaciones`);
}
const code = makeCode('FORUMS', plan.flatMap((p) => p.threads.map((t) => t.id)));
if (!args.confirm) {
  console.log(`\nCódigo de confirmación: ${code}`);
  await client.destroy(); process.exit(0);
}
if (args.confirm !== code) die(`Código incorrecto o el contenido cambió. Código actual: ${code}`);

let ok = 0, fail = 0;
for (const { forum, threads } of plan) {
  for (const t of threads) {
    try { await t.delete('forum-purge-all'); ok++; } catch (e) { fail++; console.log(`\n  ! #${forum.name}/${t.name}: ${e.message}`); }
    process.stdout.write(`\r  eliminadas: ${ok}  fallos: ${fail}   `);
    await sleep(400);
  }
}
console.log(`\n\nResumen: eliminadas ${ok}, fallos ${fail}.`);
await client.destroy();
