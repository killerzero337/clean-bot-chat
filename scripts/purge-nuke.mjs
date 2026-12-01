import { login, fetchChannel, parseArgs, die, makeCode } from '../src/lib.mjs';

const args = parseArgs();
const id = args['channel-id'];
if (!id || id === true) die('Uso: npm run nuke -- --channel-id ID [--confirm "NUKE-XXXXXXXX"] [--delete-old]');

const client = await login();
const channel = await fetchChannel(client, id);
if (!channel.clone) die('Este tipo de canal no se puede clonar.');

const code = makeCode('NUKE', [id]);
if (!args.confirm) {
  console.log(`\nSe clonará #${channel.name} (vacío)${args['delete-old'] ? ' y se borrará el original' : ''}.`);
  console.log(`Código de confirmación: ${code}`);
  console.log(`Ejecuta: npm run nuke -- --channel-id ${id} --confirm "${code}" --delete-old`);
  await client.destroy(); process.exit(0);
}
if (args.confirm !== code) die('Código incorrecto.');

const clone = await channel.clone({ reason: 'purge-nuke' });
await clone.setPosition(channel.position).catch(() => {});
console.log(`\nCanal nuevo creado: #${clone.name} (ID ${clone.id})`);
if (args['delete-old']) { await channel.delete('purge-nuke'); console.log('Canal original eliminado.'); }
await client.destroy();
