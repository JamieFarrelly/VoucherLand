import {
  json, readJson, loadAll, saveAll, todayDublin, statusOf, validateFields,
} from '../../../lib/store.js';

// PATCH /api/vouchers/:id
//   family or admin: { used: true|false }  -> mark used / undo
//   admin only: also store, title, details, validFrom, expires, code, format
export async function onRequestPatch({ request, env, params, data }) {
  const body = await readJson(request);
  if (!body) return json({ error: 'Missing details' }, 400);

  const list = await loadAll(env);
  const voucher = list.find((v) => v.id === params.id);
  if (!voucher) return json({ error: 'That voucher is gone. It may have been deleted.' }, 404);

  const { used, ...rest } = body;
  if (Object.keys(rest).length) {
    if (data.role !== 'admin') return json({ error: 'Only the admin can change voucher details.' }, 403);
    const { fields, error } = validateFields(rest, { partial: true });
    if (error) return json({ error }, 400);
    Object.assign(voucher, fields);
    if (voucher.validFrom && voucher.validFrom > voucher.expires) {
      return json({ error: 'The start date is after the expiry date.' }, 400);
    }
  }

  let removeImage = false;
  if (typeof used === 'boolean') {
    if (!used && voucher.imageRemoved && voucher.format === 'IMAGE') {
      // Picture-only vouchers can't be shown without their picture.
      return json({ error: "This voucher can't be restored because its picture was removed when it was used. Please add it again." }, 409);
    }
    voucher.usedAt = used ? new Date().toISOString() : null;
    // The picture is no longer needed once it's used. Barcodes are redrawn from the number.
    if (used) { voucher.imageRemoved = true; removeImage = true; }
  }

  await saveAll(env, list);
  if (removeImage) await env.VOUCHERS.delete(`img:${voucher.id}`);
  return json({ voucher: { ...voucher, status: statusOf(voucher, todayDublin()) } });
}

// DELETE /api/vouchers/:id  (admin)
export async function onRequestDelete({ env, params, data }) {
  if (data.role !== 'admin') return json({ error: 'Only the admin can delete vouchers.' }, 403);

  const list = await loadAll(env);
  const next = list.filter((v) => v.id !== params.id);
  if (next.length === list.length) return json({ error: 'Not found' }, 404);

  await saveAll(env, next);
  await env.VOUCHERS.delete(`img:${params.id}`);
  return json({ ok: true });
}
