import { json } from '../../lib/store.js';

// Constant-time-ish string comparison so codes can't be guessed by timing.
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// Every /api request must carry an X-Key header holding either the
// ADMIN_KEY (can add/edit/delete) or the FAMILY_KEY (can view and mark used).
export async function onRequest(ctx) {
  const { request, env } = ctx;

  if (!env.VOUCHERS) return json({ error: 'Storage is not set up yet (bind a KV namespace as VOUCHERS).' }, 500);
  if (!env.ADMIN_KEY || !env.FAMILY_KEY) return json({ error: 'ADMIN_KEY and FAMILY_KEY are not set.' }, 500);

  const key = (request.headers.get('x-key') || '').trim();
  let role = null;
  if (same(key, env.ADMIN_KEY)) role = 'admin';
  // The family code is not case sensitive, so it's easy to type in.
  else if (same(key.toLowerCase(), env.FAMILY_KEY.trim().toLowerCase())) role = 'family';

  if (!role) return json({ error: 'That code is not right.' }, 401);

  ctx.data.role = role;
  return ctx.next();
}
