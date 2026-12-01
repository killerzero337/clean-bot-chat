export const P = {
  ADMINISTRATOR: 1n << 3n,
  VIEW_CHANNEL: 1n << 10n,
  MANAGE_MESSAGES: 1n << 13n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MANAGE_THREADS: 1n << 34n,
};
const ALL = (1n << 64n) - 1n;

export const REQUIRED = [
  ['VIEW_CHANNEL', 'Ver canal'],
  ['READ_MESSAGE_HISTORY', 'Leer historial de mensajes'],
  ['MANAGE_MESSAGES', 'Gestionar mensajes'],
  ['MANAGE_THREADS', 'Gestionar hilos'],
];

function applyOverwrite(p, o) {
  p &= ~BigInt(o.deny);
  p |= BigInt(o.allow);
  return p;
}

export function computeChannelPerms({ guild, roles, member, channel }) {
  if (guild.owner_id === member.user.id) return ALL;
  let p = BigInt(roles.find((r) => r.id === guild.id)?.permissions ?? 0);
  for (const rid of member.roles) {
    const r = roles.find((x) => x.id === rid);
    if (r) p |= BigInt(r.permissions);
  }
  if (p & P.ADMINISTRATOR) return ALL;

  const ow = channel.permission_overwrites ?? [];
  const everyone = ow.find((o) => o.id === guild.id);
  if (everyone) p = applyOverwrite(p, everyone);

  let deny = 0n;
  let allow = 0n;
  for (const o of ow) {
    if (o.id !== guild.id && member.roles.includes(o.id)) {
      deny |= BigInt(o.deny);
      allow |= BigInt(o.allow);
    }
  }
  p &= ~deny;
  p |= allow;

  const mine = ow.find((o) => o.id === member.user.id);
  if (mine) p = applyOverwrite(p, mine);
  return p;
}

export function missingPerms(perms) {
  return REQUIRED.filter(([k]) => !(perms & P[k])).map(([, label]) => label);
}
