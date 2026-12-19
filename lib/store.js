// Shared helpers for the API (imported by the Pages Functions in /functions).
// Storage: one KV namespace bound as VOUCHERS.
//   "index"     -> JSON array of voucher records (no images)
//   "img:<id>"  -> the original screenshot as a data URL

const INDEX_KEY = 'index';

export const BARCODE_FORMATS = ['EAN13', 'EAN8', 'UPC', 'UPCE', 'CODE128', 'CODE39', 'ITF', 'codabar', 'IMAGE'];

export async function loadAll(env) {
  return (await env.VOUCHERS.get(INDEX_KEY, 'json')) || [];
}

export async function saveAll(env, list) {
  await env.VOUCHERS.put(INDEX_KEY, JSON.stringify(list));
}

// Vouchers are Irish, so "today" is always the date in Dublin.
export function todayDublin(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Dublin', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export function statusOf(v, today) {
  if (v.usedAt) return 'used';
  if (v.expires < today) return 'expired';
  if (v.validFrom && v.validFrom > today) return 'upcoming';
  return 'active';
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_CHARS = 4 * 1024 * 1024;

function text(value, max) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, max);
}

// Checks the editable fields. `partial` allows a subset (used when editing).
// Returns { fields } or { error }.
export function validateFields(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object') return { error: 'Missing details' };
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);

  if (!partial || has('store')) {
    out.store = text(body.store, 60);
    if (!out.store) return { error: 'Please enter the shop name' };
  }
  if (!partial || has('title')) {
    out.title = text(body.title, 80);
    if (!out.title) return { error: 'Please enter what the voucher is for, e.g. "€5 off €25"' };
  }
  if (!partial || has('details')) out.details = text(body.details, 300);
  if (!partial || has('validFrom')) {
    out.validFrom = text(body.validFrom, 10);
    if (out.validFrom && !DATE_RE.test(out.validFrom)) return { error: 'The start date is not valid' };
  }
  if (!partial || has('expires')) {
    out.expires = text(body.expires, 10);
    if (!DATE_RE.test(out.expires)) return { error: 'Please enter the expiry date' };
  }
  if (!partial || has('code')) {
    out.code = text(body.code, 100).replace(/\s+/g, '');
  }
  if (!partial || has('format')) {
    out.format = text(body.format, 20) || 'IMAGE';
    if (!BARCODE_FORMATS.includes(out.format)) return { error: 'Unknown barcode type' };
  }
  return { fields: out };
}

export function validateImage(image) {
  if (typeof image !== 'string' || !IMAGE_RE.test(image)) return 'Please add a picture of the voucher';
  if (image.length > MAX_IMAGE_CHARS) return 'That picture is too large';
  return null;
}

export function dataUrlToResponse(dataUrl) {
  const comma = dataUrl.indexOf(',');
  const mime = dataUrl.slice(5, dataUrl.indexOf(';'));
  const bin = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, {
    headers: { 'content-type': mime, 'cache-control': 'private, max-age=86400' },
  });
}
