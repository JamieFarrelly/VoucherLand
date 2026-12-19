import {
  json, readJson, loadAll, saveAll, todayDublin, statusOf, validateFields, validateImage,
} from '../../../lib/store.js';

const ORDER = { active: 0, upcoming: 1, used: 2, expired: 3 };

// GET /api/vouchers          -> vouchers that can be used now or soon
// GET /api/vouchers?all=1    -> everything (admin only)
export async function onRequestGet({ request, env, data }) {
  const today = todayDublin();
  const wantAll = data.role === 'admin' && new URL(request.url).searchParams.get('all') === '1';

  const vouchers = (await loadAll(env))
    .map((v) => ({ ...v, status: statusOf(v, today) }))
    .filter((v) => wantAll || v.status === 'active' || v.status === 'upcoming')
    .sort((a, b) =>
      ORDER[a.status] - ORDER[b.status] ||
      (a.status === 'upcoming' ? a.validFrom.localeCompare(b.validFrom) : 0) ||
      a.expires.localeCompare(b.expires) ||
      a.store.localeCompare(b.store));

  return json({ today, vouchers });
}

// POST /api/vouchers  (admin) -> add a voucher
export async function onRequestPost({ request, env, data }) {
  if (data.role !== 'admin') return json({ error: 'Only the admin can add vouchers.' }, 403);

  const body = await readJson(request);
  const { fields, error } = validateFields(body);
  if (error) return json({ error }, 400);
  const imageError = validateImage(body.image);
  if (imageError) return json({ error: imageError }, 400);
  if (fields.validFrom && fields.validFrom > fields.expires) {
    return json({ error: 'The start date is after the expiry date.' }, 400);
  }
  if (fields.format !== 'IMAGE' && !fields.code) {
    return json({ error: 'Please enter the barcode number.' }, 400);
  }

  const list = await loadAll(env);
  const today = todayDublin();
  if (fields.code && !body.allowDuplicate) {
    const dupe = list.find((v) => v.code === fields.code && statusOf(v, today) !== 'expired');
    if (dupe) return json({ error: `This barcode is already saved (${dupe.store}, ${dupe.title}).`, duplicate: true }, 409);
  }

  const voucher = {
    id: crypto.randomUUID(),
    ...fields,
    usedAt: null,
    createdAt: new Date().toISOString(),
  };

  await env.VOUCHERS.put(`img:${voucher.id}`, body.image);
  list.push(voucher);
  await saveAll(env, list);

  return json({ voucher: { ...voucher, status: statusOf(voucher, today) } }, 201);
}
