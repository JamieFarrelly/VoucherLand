// Turns the text read from a voucher screenshot into form fields.
// Pure functions, no browser needed, so it can be tested in Node too.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VLParse = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const STORES = [
    ['Dunnes Stores', /dunnes/],
    ['Tesco', /tesco/],
    ['SuperValu', /super\s*valu/],
    ['Lidl', /\blidl\b/],
    ['Aldi', /\baldi\b/],
    ['Centra', /\bcentra\b/],
    ['Spar', /\bspar\b/],
    ['M&S', /\bm\s?&\s?s\b|marks\s*(&|and)\s*spencer/],
    ['Boots', /\bboots\b/],
    ['Penneys', /penneys|primark/],
    ['Argos', /\bargos\b/],
    ['Smyths', /smyths/],
    ["Woodie's", /woodie/],
    ['Mr Price', /mr\.?\s*price/],
  ];

  const MONTHS = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
    jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
    oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  // 27 Dec 2026 | 27th December | Sun 27 Dec | 27/12/2026 | 27.12.26
  const DATE = `(?:(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\\.?,?\\s+)?(?:(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-]*${MON}\\.?(?:[\\s,]+(\\d{4}))?|(\\d{1,2})[\\/.](\\d{1,2})[\\/.](\\d{2,4}))`;

  const pad = (n) => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const validDay = (y, m, d) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  };

  // A matched date -> { d, m, y|null }
  function dateFromMatch(g, at) {
    let d; let m; let y = null;
    if (g[at + 1] !== undefined) {
      d = +g[at]; m = MONTHS[g[at + 1].toLowerCase().replace(/\./g, '')]; y = g[at + 2] ? +g[at + 2] : null;
    } else {
      d = +g[at + 3]; m = +g[at + 4]; y = +g[at + 5];
      if (y < 100) y += 2000;
    }
    if (!m || d < 1 || d > 31 || m < 1 || m > 12) return null;
    return { d, m, y };
  }

  const clean = (text) => String(text || '')
    .replace(/£/g, '€')
    .replace(/[|]/g, 'I')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\r/g, '');

  // Receipts also print a "returned up to 17/01/27" date, which is not the voucher's.
  const NOT_VOUCHER_LINE = /return|refund|exchange|receipt|statutory/i;

  function parseDates(text, todayIso) {
    const lines = clean(text).split('\n');
    // Skip refund lines and the line after them (the date often wraps onto it).
    const flat = lines.filter((l, i) => !NOT_VOUCHER_LINE.test(l) && !(i > 0 && NOT_VOUCHER_LINE.test(lines[i - 1]))).join(' ');
    const [ty, tm, td] = todayIso.split('-').map(Number);
    const out = { validFrom: '', expires: '', dateSource: '' };

    // Fill in a missing year: the next time that day comes round (allowing a couple of weeks back).
    const resolve = (dt, hintYear) => {
      if (dt.y) return dt.y;
      if (hintYear) return hintYear;
      let y = ty;
      const cutoff = Date.UTC(ty, tm - 1, td) - 14 * 86400000;
      if (Date.UTC(y, dt.m - 1, dt.d) < cutoff) y += 1;
      return y;
    };

    const one = new RegExp(DATE, 'i');
    const rangeRe = new RegExp(`(?:valid|from|between|offer|available)?\\s*(?:from\\s*)?${DATE}\\s*(?:-|–|—|to|until|till|and)\\s*${DATE}`, 'i');
    const expRe = new RegExp(`(?:expires?|expiry|expiration|valid\\s+(?:until|till|to|through|thru)|use\\s+by|ends?|ending|until|till|before|by)\\s*(?:on\\s*)?(?:date\\s*)?:?\\s*${DATE}`, 'i');

    let expiryDt = null;
    const e = expRe.exec(flat);
    if (e) expiryDt = dateFromMatch(e, 1);

    const r = rangeRe.exec(flat);
    let fromDt = null;
    let toDt = null;
    if (r) { fromDt = dateFromMatch(r, 1); toDt = dateFromMatch(r, 7); }

    // Prefer an explicit "Expires" date; otherwise the end of a range; otherwise any lone date.
    let end = expiryDt || toDt;
    out.dateSource = expiryDt ? 'expiry' : toDt ? 'range' : '';
    if (!end) {
      const any = one.exec(flat);
      if (any) { end = dateFromMatch(any, 1); out.dateSource = 'guess'; }
    }
    if (!end) return out;

    const endYear = resolve(end, null);
    if (!validDay(endYear, end.m, end.d)) return out;
    out.expires = iso(endYear, end.m, end.d);

    if (fromDt) {
      let y = resolve(fromDt, endYear);
      if (!fromDt.y && Date.UTC(y, fromDt.m - 1, fromDt.d) > Date.UTC(endYear, end.m - 1, end.d)) y -= 1;
      if (validDay(y, fromDt.m, fromDt.d) && iso(y, fromDt.m, fromDt.d) <= out.expires) {
        out.validFrom = iso(y, fromDt.m, fromDt.d);
      }
    }
    return out;
  }

  function parseStore(text) {
    const flat = clean(text).toLowerCase().replace(/\s+/g, ' ');
    for (const [name, re] of STORES) if (re.test(flat)) return name;
    // Otherwise the first short line is often the shop's logo.
    const first = clean(text).split('\n').map((l) => l.trim()).find(Boolean) || '';
    if (/^[A-Z&' .-]{2,24}$/.test(first) && first.split(' ').length <= 3) {
      return first.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
    }
    return '';
  }

  function parseTitle(text) {
    const flat = clean(text).replace(/\n/g, ' ');
    const eur = '(?:€|eur\\s?)\\s?(\\d+(?:[.,]\\d{1,2})?)';
    const fmt = (s) => s.replace(',', '.').replace(/\.00$/, '');
    let m;

    // "€5 OFF €25"
    if ((m = new RegExp(`${eur}\\s*off\\s*(?:when you spend\\s*|your (?:next )?shop of\\s*|orders? (?:over|of)\\s*)?${eur}`, 'i').exec(flat))) {
      return `€${fmt(m[1])} off €${fmt(m[2])}`;
    }
    // "€5 OFF" + "spend €25 or more"
    const spend = new RegExp(`(?:spend|shop of|order of|minimum(?: spend)?(?: of)?|min\\.? spend)\\s*(?:at least\\s*)?${eur}`, 'i').exec(flat);
    if ((m = new RegExp(`${eur}\\s*off`, 'i').exec(flat))) {
      return `€${fmt(m[1])} off${spend ? ` €${fmt(spend[1])}` : ''}`;
    }
    // "20% off"
    if ((m = /(\d{1,2})\s?%\s*off/i.exec(flat))) {
      return `${m[1]}% off${spend ? ` €${fmt(spend[1])}` : ''}`;
    }
    if ((m = /save\s*(?:up to\s*)?(?:€|eur\s?)\s?(\d+(?:[.,]\d{1,2})?)/i.exec(flat))) {
      return spend ? `€${fmt(m[1])} off €${fmt(spend[1])}` : `Save €${fmt(m[1])}`;
    }
    if ((m = /(buy\s*\d+\s*get\s*\d+\s*(?:free|half price)?|\d\s*for\s*(?:€|eur\s?)\s?\d+(?:[.,]\d{1,2})?)/i.exec(flat))) {
      return m[1].replace(/\s+/g, ' ').replace(/^./, (c) => c.toUpperCase());
    }
    if ((m = new RegExp(`${eur}\\s*(?:gift\\s*)?(?:voucher|reward|credit)`, 'i').exec(flat))) return `€${fmt(m[1])} voucher`;
    if ((m = /\bfree\s+[a-z ]{3,30}/i.exec(flat))) return m[0].trim().replace(/^./, (c) => c.toUpperCase());
    return '';
  }

  function parseDetails(text) {
    const lines = clean(text).split('\n').map((l) => l.trim()).filter(Boolean);
    const start = lines.findIndex((l) => /\b(spend|when you|minimum|min\.? spend|valid (on|in|at|for)|excludes?|applies|only|selected)\b/i.test(l)
      && !/^(expires?|valid\s+\d)/i.test(l));
    if (start < 0) return '';
    const parts = [];
    for (let i = start; i < lines.length && parts.length < 4; i++) {
      const l = lines[i];
      if (/^(expires?|expiry|use\s+by|valid\s+(from\s+)?\d|(voucher|coupon|offer)\s+val|terms|t&cs?|\d[\d\s]{7,}$)/i.test(l)) break;
      if (/^\d[\d\s]{7,}$/.test(l)) break;
      const tidy = l.replace(/^[^A-Za-z0-9€]+|[^A-Za-z0-9€.)!%]+$/g, '').replace(/\s+[|I1il]\s*[-—]?\s*$/g, '').trim();
      if (tidy) parts.push(tidy);
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  }

  // The digits printed under a barcode. Only EAN-13/EAN-8 numbers whose
  // check digit is right are accepted, so a misread number is never used.
  function eanOk(digits) {
    const n = digits.split('').map(Number);
    const check = n.pop();
    let sum = 0;
    n.reverse().forEach((v, i) => { sum += v * (i % 2 === 0 ? 3 : 1); });
    return (10 - (sum % 10)) % 10 === check;
  }
  function parseCode(text) {
    const runs = (String(text || '').match(/\d[\d ]{6,18}\d/g) || []).map((r) => r.replace(/ /g, ''));
    for (const len of [13, 8]) {
      const hit = runs.find((r) => r.length === len && eanOk(r));
      if (hit) return { code: hit, codeFormat: len === 13 ? 'EAN13' : 'EAN8' };
    }
    return { code: '', codeFormat: '' };
  }

  function parseVoucher(text, todayIso) {
    return {
      ...parseCode(text),
      store: parseStore(text),
      title: parseTitle(text),
      ...parseDates(text, todayIso),
      details: parseDetails(text),
    };
  }

  return { parseVoucher, parseCode, parseDates, parseStore, parseTitle, parseDetails };
});
