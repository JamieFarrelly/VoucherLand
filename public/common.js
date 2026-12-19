// Shared by the family page (index.html) and the admin page (admin.html).
window.VL = (() => {
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
  };

  async function api(key, path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method,
        headers: { 'x-key': key || '', ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch {
      const err = new Error('Could not connect. Check the internet and try again.');
      err.offline = true;
      throw err;
    }
    if (res.headers.get('content-type')?.includes('application/json')) {
      const data = await res.json();
      if (!res.ok) {
        const err = new Error(data.error || 'Something went wrong.');
        Object.assign(err, { status: res.status, data });
        throw err;
      }
      return data;
    }
    if (!res.ok) throw Object.assign(new Error('Something went wrong.'), { status: res.status });
    return res;
  }

  // Dates are 'YYYY-MM-DD' strings in Irish time. Compare them as UTC days.
  const toUTC = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const daysBetween = (from, to) => Math.round((toUTC(to) - toUTC(from)) / 86400000);
  const fmtDate = (iso, withYear = false) => new Date(toUTC(iso)).toLocaleDateString('en-IE', {
    weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC',
  });
  const todayDublin = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Dublin', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());

  // A calm colour per shop, so the same shop always looks the same.
  const COLOURS = ['#1f6f5c', '#2952a3', '#a33b29', '#7a3fa0', '#9a6a00', '#2f6f8f', '#8a2d5a', '#3d6b1f'];
  function shopColour(name) {
    let h = 0;
    for (const ch of (name || '').toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return COLOURS[h % COLOURS.length];
  }

  // Draws a barcode into an <svg>. Returns false if it can't (then show the picture).
  function drawBarcode(svg, code, format) {
    if (!code || !format || format === 'IMAGE' || !window.JsBarcode) return false;
    try {
      let valid = true;
      window.JsBarcode(svg, code, {
        format,
        width: 3,
        height: 140,
        margin: 36,
        fontSize: 26,
        textMargin: 6,
        background: '#ffffff',
        lineColor: '#000000',
        valid: (ok) => { valid = ok; },
      });
      if (!valid) return false;
      // Make it stretch to the screen width while keeping its shape.
      const w = svg.getAttribute('width'); const h = svg.getAttribute('height');
      svg.setAttribute('viewBox', `0 0 ${parseFloat(w)} ${parseFloat(h)}`);
      svg.removeAttribute('width'); svg.removeAttribute('height');
      svg.style.width = '100%'; svg.style.height = 'auto';
      return true;
    } catch {
      return false;
    }
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  return { store, api, daysBetween, fmtDate, todayDublin, shopColour, drawBarcode, esc };
})();
