import { json, todayDublin } from '../../lib/store.js';

// Tells the page who it is talking to. The admin also gets the family code,
// so the admin page can build the link to send to family.
export async function onRequestGet({ env, data }) {
  const out = { role: data.role, today: todayDublin() };
  if (data.role === 'admin') out.familyKey = env.FAMILY_KEY;
  return json(out);
}
