(() => {
  const { api, store, daysBetween, fmtDate, shopColour, drawBarcode, esc } = window.VL;
  const KEY_NAME = 'vl_family_code';
  const $ = (id) => document.getElementById(id);

  let key = store.get(KEY_NAME);
  let vouchers = [];
  let today = window.VL.todayDublin();
  let wakeLock = null;
  let toastTimer = null;
  const imageUrls = new Map();

  // A link like https://site/#code=abc123 saves the code on this phone.
  const fromLink = new URLSearchParams(location.hash.slice(1)).get('code');
  if (fromLink) {
    key = fromLink.trim();
    store.set(KEY_NAME, key);
    history.replaceState(null, '', location.pathname);
  }

  function show(section) {
    for (const id of ['login', 'list', 'voucher']) $(id).hidden = id !== section;
    window.scrollTo(0, 0);
  }

  function whenText(v) {
    if (v.status === 'upcoming') {
      return { text: `Can use from ${fmtDate(v.validFrom)}`, cls: '' };
    }
    const left = daysBetween(today, v.expires);
    if (left <= 0) return { text: 'Use by today – last day!', cls: 'urgent' };
    if (left === 1) return { text: 'Use by tomorrow', cls: 'urgent' };
    if (left <= 3) return { text: `Use by ${fmtDate(v.expires)} (${left} days left)`, cls: 'soon' };
    return { text: `Use by ${fmtDate(v.expires)}`, cls: '' };
  }

  function cardHtml(v) {
    const w = whenText(v);
    return `<button class="card ${v.status}" type="button" data-id="${esc(v.id)}">
      <span class="band" style="background:${shopColour(v.store)}"></span>
      <span class="body">
        <span class="shop" style="color:${shopColour(v.store)}">${esc(v.store)}</span>
        <span class="title" style="display:block">${esc(v.title)}</span>
        <span class="when ${w.cls}">${esc(w.text)}</span>
      </span>
      <span class="go" aria-hidden="true">›</span>
    </button>`;
  }

  function renderList() {
    const active = vouchers.filter((v) => v.status === 'active');
    const upcoming = vouchers.filter((v) => v.status === 'upcoming');
    let html = '';
    if (!active.length && !upcoming.length) {
      html = `<div class="empty"><strong>No vouchers right now</strong>New ones will show up here when they're added.</div>`;
    }
    if (active.length) html += `<div class="cards">${active.map(cardHtml).join('')}</div>`;
    if (upcoming.length) html += `<h2>Coming soon</h2><div class="cards">${upcoming.map(cardHtml).join('')}</div>`;
    $('list-body').innerHTML = html;
    $('tip').hidden = active.length === 0;
  }

  function renderError(message) {
    $('list-body').innerHTML = `<div class="empty"><strong>Couldn't load the vouchers</strong>${esc(message)}
      <div style="margin-top:18px"><button class="btn btn-primary" type="button" id="retry">Try again</button></div></div>`;
    $('retry').onclick = () => load();
  }

  async function load({ quiet = false } = {}) {
    if (!key) { show('login'); return; }
    if (!quiet) $('list-body').innerHTML = '<p class="spinner">Loading…</p>';
    try {
      const data = await api(key, '/api/vouchers');
      vouchers = data.vouchers;
      today = data.today;
      renderList();
      // If a voucher is open but has since been used or expired, go back.
      if (!$('voucher').hidden && history.state?.v && !vouchers.some((v) => v.id === history.state.v)) {
        history.back();
      }
    } catch (err) {
      if (err.status === 401) {
        store.del(KEY_NAME); key = null;
        $('login-error').textContent = 'That code no longer works. Please type in the new one.';
        show('login');
        return;
      }
      if (!quiet) renderError(err.message);
    }
  }

  async function keepScreenOn(on) {
    try {
      if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
      else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch { /* not supported – no problem */ }
  }

  async function loadImage(v) {
    if (imageUrls.has(v.id)) return imageUrls.get(v.id);
    const res = await api(key, `/api/vouchers/${encodeURIComponent(v.id)}/image`);
    const url = URL.createObjectURL(await res.blob());
    imageUrls.set(v.id, url);
    return url;
  }

  async function showOriginal(v) {
    const holder = $('original-holder');
    const btn = $('show-original');
    if (btn) btn.hidden = true;
    holder.innerHTML = '<p class="spinner">Loading picture…</p>';
    try {
      const url = await loadImage(v);
      holder.innerHTML = `<img class="original" alt="Picture of the voucher" src="${url}">`;
    } catch (err) {
      holder.innerHTML = `<p class="error">${esc(err.message)}</p>`;
      if (btn) btn.hidden = false;
    }
  }

  function renderVoucher(v) {
    const w = whenText(v);
    $('voucher-body').innerHTML = `
      ${v.status === 'upcoming' ? `<div class="warn">Not ready yet – this voucher works from ${esc(fmtDate(v.validFrom))}.</div>` : ''}
      <div class="ticket">
        <div class="shop" style="color:${shopColour(v.store)}">${esc(v.store)}</div>
        <div class="title">${esc(v.title)}</div>
        <div class="when ${w.cls}">${esc(w.text)}</div>
        <div class="barcode-wrap"><svg id="barcode" role="img" aria-label="Barcode ${esc(v.code)}"></svg></div>
        <div id="original-holder"></div>
        ${v.details ? `<p class="details">${esc(v.details)}</p>` : ''}
      </div>
      <p class="hint">Show this screen at the till. Turn the screen brightness up if it doesn't scan.</p>
      <button class="btn btn-primary" type="button" id="used">I've used this voucher</button>
      <div style="text-align:center"><button class="linkish" type="button" id="show-original">Show the original picture</button></div>`;

    const drawn = drawBarcode($('barcode'), v.code, v.format);
    if (!drawn) {
      $('barcode').remove();
      showOriginal(v); // no barcode we can draw, so show the screenshot itself
    }
    $('show-original').onclick = () => showOriginal(v);
    $('used').onclick = () => askUsed(v);
  }

  function openVoucher(id, push = true) {
    const v = vouchers.find((x) => x.id === id);
    if (!v) return;
    if (push) history.pushState({ v: id }, '');
    renderVoucher(v);
    show('voucher');
    keepScreenOn(true);
  }

  function closeVoucher() {
    keepScreenOn(false);
    renderList();
    show('list');
  }

  function askUsed(v) {
    $('confirm').hidden = false;
    $('confirm-yes').focus();
    $('confirm-yes').onclick = async () => {
      $('confirm-yes').disabled = true;
      try {
        await api(key, `/api/vouchers/${encodeURIComponent(v.id)}`, { method: 'PATCH', body: { used: true } });
        vouchers = vouchers.filter((x) => x.id !== v.id);
        $('confirm').hidden = true;
        history.back(); // back to the list
        // Picture-only vouchers lose their picture when used, so they can't be undone.
        const undo = v.format === 'IMAGE' ? null : async () => {
          await api(key, `/api/vouchers/${encodeURIComponent(v.id)}`, { method: 'PATCH', body: { used: false } });
          await load({ quiet: true });
        };
        showToast(`Done – ${v.store} ${v.title} marked as used.`, undo);
      } catch (err) {
        $('confirm').hidden = true;
        alert(err.message);
      } finally {
        $('confirm-yes').disabled = false;
      }
    };
  }

  function showToast(text, onUndo) {
    clearTimeout(toastTimer);
    $('toast-text').textContent = text;
    $('toast').hidden = false;
    $('toast-undo').hidden = !onUndo;
    $('toast-undo').onclick = async () => {
      $('toast').hidden = true;
      try { await onUndo(); } catch (err) { alert(err.message); }
    };
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 10000);
  }

  // Events
  $('confirm-no').onclick = () => { $('confirm').hidden = true; };
  $('confirm').addEventListener('click', (e) => { if (e.target === $('confirm')) $('confirm').hidden = true; });
  $('back').onclick = () => history.back();
  $('list-body').addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    if (card) openVoucher(card.dataset.id);
  });
  window.addEventListener('popstate', (e) => {
    if (e.state?.v) openVoucher(e.state.v, false);
    else closeVoucher();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !key) return;
    load({ quiet: true });
    if (!$('voucher').hidden) keepScreenOn(true);
  });

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const typed = $('code').value.trim();
    if (!typed) { $('login-error').textContent = 'Please type in the code.'; return; }
    try {
      await api(typed, '/api/me');
      key = typed;
      store.set(KEY_NAME, key);
      $('login-error').textContent = '';
      show('list');
      load();
    } catch (err) {
      $('login-error').textContent = err.status === 401 ? 'That code is not right. Please try again.' : err.message;
    }
  });

  // Start
  history.replaceState(null, '');
  if (key) { show('list'); load(); } else { show('login'); }
})();
