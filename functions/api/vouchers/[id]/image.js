import { json, dataUrlToResponse } from '../../../../lib/store.js';

// GET /api/vouchers/:id/image -> the original screenshot
export async function onRequestGet({ env, params }) {
  const image = await env.VOUCHERS.get(`img:${params.id}`);
  if (!image) return json({ error: 'No picture for this voucher' }, 404);
  return dataUrlToResponse(image);
}
