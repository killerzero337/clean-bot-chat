import path from 'node:path';
import { login, fetchChannel, parseArgs, die, scanMessages, printPreview, makeCode, writeJson } from '../src/lib.mjs';

const args = parseArgs();
const channelId = args['channel-id'];
if (!channelId || channelId === true) die('Uso: npm run preview -- --channel-id ID [--contains "texto"] [--author-id ID] [--max-scan 5000] [--include-pinned]');

const opts = {
  maxScan: Number(args['max-scan'] || 5000),
  contains: args.contains && args.contains !== true ? args.contains : undefined,
  authorId: args['author-id'] && args['author-id'] !== true ? args['author-id'] : undefined,
  includePinned: !!args['include-pinned'],
};

const client = await login({ messageContent: !!opts.contains });
const channel = await fetchChannel(client, channelId);
if (!channel.messages) die('Ese canal no tiene mensajes directos (¿es un foro? usa npm run forum).');

console.log(`\nEscaneando #${channel.name} ...\n`);
const { items, scanned } = await scanMessages(channel, opts);
printPreview(items, scanned);

const code = makeCode('PURGE', [channelId, ...items.map((i) => i.id)]);
writeJson(path.resolve('tmp/purge-preview.json'), { channelId, createdAt: new Date().toISOString(), opts, code, items });

console.log(`\nVista previa guardada en ./tmp/purge-preview.json`);
console.log(`Código de confirmación: ${code}`);
await client.destroy();
