import path from 'node:path';
import { login, fetchChannel, parseArgs, die, makeCode, readJson, writeJson, deleteItems } from '../src/lib.mjs';

const args = parseArgs();
const channelId = args['channel-id'];
const confirm = args.confirm;
if (!channelId || !confirm || confirm === true) die('Uso: npm run purge -- --channel-id ID --confirm "PURGE-XXXXXXXX"');

const prev = readJson(path.resolve('tmp/purge-preview.json'));
if (!prev) die('No hay vista previa. Ejecuta primero: npm run preview');
if (prev.channelId !== channelId) die(`La vista previa es del canal ${prev.channelId}, no de ${channelId}.`);

const code = makeCode('PURGE', [prev.channelId, ...prev.items.map((i) => i.id)]);
if (code !== prev.code) die('El archivo de vista previa fue modificado. Repite la vista previa.');
if (confirm !== code) die('Código de confirmación incorrecto.');

const statePath = path.resolve('tmp/purge-state.json');
let state = readJson(statePath);
if (!state || state.code !== code) state = { code, deleted: [] };
const done = new Set(state.deleted);
const pending = prev.items.filter((i) => !done.has(i.id));

const client = await login();
const channel = await fetchChannel(client, channelId);
console.log(`\nBorrando ${pending.length} mensajes de #${channel.name} (ya hechos: ${done.size})...\n`);

const { ok, fail } = await deleteItems(channel, pending, (ids) => {
  ids.forEach((id) => done.add(id));
  state.deleted = [...done];
  writeJson(statePath, state);
});

console.log(`\nResumen: eliminados ${ok}, fallos ${fail}.`);
if (fail) console.log('Si hubo fallos, repite el comando para reintentar lo pendiente.');
await client.destroy();
