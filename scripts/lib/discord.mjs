import { sleep } from './util.mjs';

const API = process.env.DISCORD_API_BASE || 'https://discord.com/api/v10';

export class DiscordError extends Error {
  constructor(status, body, method, path) {
    super(`Discord ${status} en ${method} ${path}: ${body?.message ?? 'error'} (código ${body?.code ?? '-'})`);
    this.status = status;
    this.code = body?.code;
    this.method = method;
    this.path = path;
  }
}

export function createClient(token) {
  let blockedUntil = 0;

  async function request(method, path, { body, query } = {}) {
    const url = new URL(API + path);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
      }
    }

    for (let attempt = 0; attempt < 8; attempt++) {
      const wait = blockedUntil - Date.now();
      if (wait > 0) await sleep(wait);

      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bot ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'DiscordBot (forum-clear-replies, 1.0.0)',
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

      if (res.status === 429) {
        const data = await res.json().catch(() => ({}));
        const retry = Number(data.retry_after) || Number(res.headers.get('retry-after')) || 1;
        blockedUntil = Date.now() + retry * 1000 + 250;
        continue;
      }
      if (res.status >= 500) {
        await sleep(1000 * (attempt + 1));
        continue;
      }

      const remaining = res.headers.get('x-ratelimit-remaining');
      const resetAfter = res.headers.get('x-ratelimit-reset-after');
      if (remaining === '0' && resetAfter) {
        blockedUntil = Date.now() + Number(resetAfter) * 1000 + 100;
      }

      if (res.status === 204) return null;
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
      if (!res.ok) throw new DiscordError(res.status, data, method, path);
      return data;
    }
    throw new Error(`Demasiados reintentos en ${method} ${path}`);
  }

  return {
    get: (path, query) => request('GET', path, { query }),
    post: (path, body) => request('POST', path, { body }),
    patch: (path, body) => request('PATCH', path, { body }),
    del: (path) => request('DELETE', path),
  };
}
