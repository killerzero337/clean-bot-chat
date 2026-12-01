import { ChannelType, ChannelFlags } from 'discord.js';
import { login, fetchChannel, parseArgs, die, makeCode, getAllThreads, sleep } from '../src/lib.mjs';

const args = parseArgs();
const id = args['channel-id'];
if (!id || id === true) die('Uso: npm run forum -- --channel-id ID_FORO [--include-pinned] [--confirm "FORUM-XXXXXXXX"]');
const includePinned = !!args['include-pinned'];

const client = await login();
const forum = await fetchChannel(client, id);
if (forum.type !== ChannelType.GuildForum && forum.type !== ChannelType.GuildMedia) die('Ese canal no es un foro.');

const all = await getAllThreads(forum);
const threads = all.filter((t) => includePinned || !t.flags?.has(ChannelFlags.Pinned));
console.log(`\nForo #${forum.name}: ${all.length} publicaciones, ${threads.length} a eliminar.\n`);
threads.slice(0, 15).forEach((t) => console.log(`  · ${t.name}`));
if (threads.length > 15) console.log(`  ... y ${threads.length - 15} más`);

const code = makeCode('FORUM', [id, ...threads.map((t) => t.id)]);
if (!args.confirm) {
  console.log(`\nCódigo de confirmación: ${code}`);
  console.log(`Ejecuta: npm run forum -- --channel-id ${id} --confirm "${code}"`);
  await client.destroy(); process.exit(0);
}
if (args.confirm !== code) die(`Código incorrecto o el contenido cambió. Código actual: ${code}`);

let ok = 0, fail = 0;
for (const t of threads) {
  try { await t.delete('forum-purge'); ok++; } catch (e) { fail++; console.log(`\n  ! ${t.name}: ${e.message}`); }
  process.stdout.write(`\r  eliminadas: ${ok}  fallos: ${fail}   `);
  await sleep(400);
}
console.log(`\n\nResumen: eliminadas ${ok}, fallos ${fail}.`);
await client.destroy();
