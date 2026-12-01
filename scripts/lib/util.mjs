import fs from 'node:fs';

export const DISCORD_EPOCH = 1420070400000n;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function snowflakeToMs(id) {
  return Number((BigInt(id) >> 22n) + DISCORD_EPOCH);
}

// Discord solo permite borrado masivo de mensajes de menos de 14 dias
// usamos 13,5 dias como margen de seguridad
const FAST_LIMIT_MS = 13.5 * 24 * 3600 * 1000;
export const isFast = (id) => Date.now() - snowflakeToMs(id) < FAST_LIMIT_MS;

export function cmpSnowflake(a, b) {
  const x = BigInt(a);
  const y = BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

export function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}
