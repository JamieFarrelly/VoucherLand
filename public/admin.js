(() => {
  const { api, store, fmtDate, drawBarcode, esc } = window.VL;
  const KEY_NAME = 'vl_admin_key';
  const $ = (id) => document.getElementById(id);

  let key = store.get(KEY_NAME);
  let all = [];
  let imageData = null; // data URL of the (shrunk) screenshot
  let editingId = null;

  // ---------- Sign in ----------
  async function start() {
    if (!key) { $('login').hidden = false; $('app').hidden = true; return; }
    try {
      const me = await api(key, '/api/me');
      if (me.role !== 'admin') throw Object.assign(new Error('That is the family code, not the admin key.'), { status: 401 });
      $('login').hidden = true; $('app').hidden = false;
      const link = `${location.origin}/#code=${encodeURIComponent(me.familyKey)}`;
      $('family-link').value = link;
      if (navigator.share) $('share-link').hidden = false;
      await refresh();
    } catch (err) {
      if (err.status === 401) { store.del(KEY_NAME); key = null; }
      $('login-msg').textContent = err.message;
      $('login').hidden = false; $('app').hidden = true;
    }
  }

  $('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    key = $('admin-key').value.trim();
    store.set(KEY_NAME, key);
    $('login-msg').textContent = '';
    start();
  });
  $('sign-out').onclick = () => { store.del(KEY_NAME); key = null; location.reload(); };

  // ---------- Family link ----------
  $('copy-link').onclick = async () => {
    try { await navigator.clipboard.writeText($('family-link').value); $('copy-link').textContent = 'Copied'; }
    catch { $('family-link').select(); document.execCommand('copy'); $('copy-link').textContent = 'Copied'; }
    setTimeout(() => { $('copy-link').textContent = 'Copy'; }, 2000);
  };
  $('share-link').onclick = () => navigator.share({ title: 'Vouchers', text: 'Here are the shop vouchers:', url: $('family-link').value }).catch(() => {});

  // ---------- Reading the screenshot ----------
  const ZX_TO_JS = {
    EAN_13: 'EAN13', EAN_8: 'EAN8', UPC_A: 'UPC', UPC_E: 'UPCE', CODE_128: 'CODE128',
    CODE_39: 'CODE39', ITF: 'ITF', CODABAR: 'codabar',
  };
  const NATIVE_TO_JS = {
    ean_13: 'EAN13', ean_8: 'EAN8', upc_a: 'UPC', upc_e: 'UPCE', code_128: 'CODE128',
    code_39: 'CODE39', itf: 'ITF', codabar: 'codabar',
  };

  async function readBarcode(blob) {
    // The browser's own scanner first (Chrome/Android), then ZXing.
    if ('BarcodeDetector' in window) {
      try {
        const found = await new window.BarcodeDetector().detect(await createImageBitmap(blob));
        if (found[0]) return { code: found[0].rawValue, format: NATIVE_TO_JS[found[0].format] || 'IMAGE', raw: found[0].format };
      } catch { /* fall through */ }
    }
    if (window.ZXing) {
      const url = URL.createObjectURL(blob);
      try {
        const hints = new Map([[window.ZXing.DecodeHintType.TRY_HARDER, true]]);
        const reader = new window.ZXing.BrowserMultiFormatReader(hints);
        const res = await reader.decodeFromImageUrl(url);
        const name = window.ZXing.BarcodeFormat[res.getBarcodeFormat()];
        return { code: res.getText(), format: ZX_TO_JS[name] || 'IMAGE', raw: name };
      } catch { /* not found */ } finally { URL.revokeObjectURL(url); }
    }
    return null;
  }


  // Reads the printed text (shop, offer, dates, conditions). Loaded on first use (about 7 MB).
  let ocrWorker = null;
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src; el.onload = resolve; el.onerror = () => reject(new Error('Could not load the text reader'));
      document.head.appendChild(el);
    });
  }
  async function readText(dataUrl, onStatus) {
    if (!window.Tesseract) { onStatus('Loading the text reader (first time only)…'); await loadScript('/vendor/tesseract/tesseract.min.js'); }
    if (!ocrWorker) {
      ocrWorker = await window.Tesseract.createWorker('eng', 1, {
        workerPath: '/vendor/tesseract/worker.min.js', corePath: '/vendor/tesseract/', langPath: '/vendor/tesseract/',
        workerBlobURL: false, gzip: true,
      });
    }
    onStatus('Reading the text…');
    const { data } = await ocrWorker.recognize(dataUrl);
    return data.text;
  }

  const AUTOFILL = [['store', 'shop'], ['title', 'offer'], ['validFrom', 'start date'], ['expires', 'expiry date'], ['details', 'conditions']];
  // Only fills boxes that are still empty, so nothing you've typed is overwritten.
  function autofill(text) {
    const parsed = window.VLParse.parseVoucher(text, window.VL.todayDublin());
    const filled = []; const missing = [];
    for (const [field, label] of AUTOFILL) {
      if (!parsed[field]) { if (!$(field).value && field !== 'validFrom' && field !== 'details') missing.push(label); continue; }
      if ($(field).value) continue;
      $(field).value = parsed[field];
      filled.push(label);
    }
    return { filled, missing };
  }

  // Shrinks big screenshots so they store quickly.
  function shrink(blob, maxSide = 1400) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(blob);
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.88));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture we can open.')); };
      img.src = url;
    });
  }

  async function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) { setMsg('Please choose a picture file.', 'bad'); return; }
    setMsg('');
    $('preview').hidden = false;
    $('scan-note').textContent = 'Reading barcode…';
    $('scan-note').className = 'note';
    try {
      imageData = await shrink(file);
      $('preview-img').src = imageData;
    } catch (err) { setMsg(err.message, 'bad'); return; }

    const found = await readBarcode(file);
    if (found) {
      $('code').value = found.code;
      $('format').value = found.format;
      $('scan-note').textContent = found.format === 'IMAGE'
        ? `Found a ${found.raw} code – the picture will be shown at the till.`
        : `Barcode found: ${found.code}`;
      $('scan-note').className = 'note ok';
    } else {
      $('scan-note').textContent = "Couldn't read a barcode. Type the number in, or choose \"Show picture only\".";
      $('scan-note').className = 'note bad';
    }
    updateBarcodePreview();

    // Now the printed text. The form stays usable while this runs.
    const forFile = imageData;
    const info = $('ocr-note');
    info.className = 'note'; info.textContent = '';
    try {
      const text = await readText(forFile, (t) => { info.textContent = t; });
      if (forFile !== imageData) return; // a different picture was chosen meanwhile
      const { filled, missing } = autofill(text);
      if (filled.length) {
        info.textContent = `Filled in from the picture: ${filled.join(', ')}. Please check them.`;
        info.className = 'note ok';
      } else {
        info.textContent = "Couldn't read the details from the picture. Please type them in.";
        info.className = 'note bad';
      }
      if (filled.length && missing.length) info.textContent += ` Still needed: ${missing.join(', ')}.`;
    } catch (err) {
      info.textContent = `Couldn't read the text (${err.message}). Please type the details in.`;
      info.className = 'note bad';
    }
    if (!$('store').value) $('store').value = store.get('vl_last_store') || '';
    const next = ['store', 'title', 'expires'].find((f) => !$(f).value);
    if (next) $(next).focus();
  }

  function updateBarcodePreview() {
    const svg = $('preview-barcode');
    svg.innerHTML = '';
    const ok = drawBarcode(svg, $('code').value.replace(/\s+/g, ''), $('format').value);
    svg.style.display = ok ? '' : 'none';
    if (!ok && $('code').value && $('format').value !== 'IMAGE') {
      $('scan-note').textContent = 'That number doesn\'t fit the barcode type chosen.';
      $('scan-note').className = 'note bad';
      $('preview').hidden = false;
    }
  }
  $('code').addEventListener('input', updateBarcodePreview);
  $('format').addEventListener('change', updateBarcodePreview);

  const drop = $('drop');
  drop.onclick = () => $('file').click();
  drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } };
  $('file').onchange = () => handleFile($('file').files[0]);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handleFile(e.dataTransfer.files[0]); });
  document.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    if (item) { e.preventDefault(); handleFile(item.getAsFile()); }
  });

  // ---------- Save ----------
  function setMsg(text, cls = '') { $('form-msg').textContent = text; $('form-msg').className = `msg ${cls}`; }

  function resetForm() {
    $('form').reset();
    imageData = null; editingId = null;
    $('preview').hidden = true; $('preview-img').removeAttribute('src'); $('preview-barcode').innerHTML = ''; $('ocr-note').textContent = '';
    $('form-title').textContent = 'Add a voucher';
    $('save').textContent = 'Save voucher';
    $('drop').hidden = false;
    $('file').value = '';
  }
  $('clear-form').onclick = () => { resetForm(); setMsg(''); };

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      store: $('store').value, title: $('title').value, details: $('details').value,
      validFrom: $('validFrom').value, expires: $('expires').value,
      code: $('code').value, format: $('format').value,
    };
    if (!editingId && !imageData) { setMsg('Please add the screenshot first.', 'bad'); return; }
    $('save').disabled = true;
    setMsg('Saving…');
    try {
      if (editingId) {
        await api(key, `/api/vouchers/${encodeURIComponent(editingId)}`, { method: 'PATCH', body });
      } else {
        try {
          await api(key, '/api/vouchers', { method: 'POST', body: { ...body, image: imageData } });
        } catch (err) {
          if (!err.data?.duplicate || !confirm(`${err.message}\n\nSave it again anyway?`)) throw err;
          await api(key, '/api/vouchers', { method: 'POST', body: { ...body, image: imageData, allowDuplicate: true } });
        }
      }
      store.set('vl_last_store', body.store);
      resetForm();
      setMsg('Saved.', 'ok');
      await refresh();
    } catch (err) {
      setMsg(err.message, 'bad');
    } finally {
      $('save').disabled = false;
    }
  });

  // ---------- List ----------
  async function refresh() {
    const data = await api(key, '/api/vouchers?all=1');
    all = data.vouchers;
    renderItems();
  }

  function renderItems() {
    const showOld = $('show-old').checked;
    const list = all.filter((v) => showOld || v.status === 'active' || v.status === 'upcoming');
    if (!list.length) {
      $('items').innerHTML = `<p class="note">${all.length ? 'Nothing current. Tick the box to see used and expired ones.' : 'No vouchers yet.'}</p>`;
      return;
    }
    $('items').innerHTML = list.map((v) => `
      <div class="item">
        <div class="info">
          <div class="t">${esc(v.store)} – ${esc(v.title)}<span class="pill ${v.status}">${v.status}</span></div>
          <div class="m">${v.validFrom ? `${esc(fmtDate(v.validFrom))} – ` : 'Until '}${esc(fmtDate(v.expires, true))}
            · ${esc(v.code || 'picture only')}${v.usedAt ? ` · used ${esc(new Date(v.usedAt).toLocaleString('en-IE', { dateStyle: 'medium', timeStyle: 'short' }))}` : ''}</div>
        </div>
        <div class="btns">
          <button class="plain" type="button" data-act="used" data-id="${esc(v.id)}">${v.usedAt ? 'Mark unused' : 'Mark used'}</button>
          <button class="plain" type="button" data-act="edit" data-id="${esc(v.id)}">Edit</button>
          <button class="danger" type="button" data-act="delete" data-id="${esc(v.id)}">Delete</button>
        </div>
      </div>`).join('');
  }
  $('show-old').onchange = renderItems;

  $('items').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const v = all.find((x) => x.id === btn.dataset.id);
    if (!v) return;
    try {
      if (btn.dataset.act === 'used') {
        await api(key, `/api/vouchers/${encodeURIComponent(v.id)}`, { method: 'PATCH', body: { used: !v.usedAt } });
      } else if (btn.dataset.act === 'delete') {
        if (!confirm(`Delete ${v.store} – ${v.title}? This can't be undone.`)) return;
        await api(key, `/api/vouchers/${encodeURIComponent(v.id)}`, { method: 'DELETE' });
      } else if (btn.dataset.act === 'edit') {
        startEdit(v);
        return;
      }
      await refresh();
    } catch (err) { alert(err.message); }
  });

  async function startEdit(v) {
    resetForm();
    editingId = v.id;
    for (const f of ['store', 'title', 'details', 'validFrom', 'expires', 'code', 'format']) $(f).value = v[f] || '';
    $('form-title').textContent = `Edit ${v.store} – ${v.title}`;
    $('save').textContent = 'Save changes';
    $('drop').hidden = true;
    $('preview').hidden = false;
    $('scan-note').textContent = '';
    updateBarcodePreview();
    try {
      const res = await api(key, `/api/vouchers/${encodeURIComponent(v.id)}/image`);
      $('preview-img').src = URL.createObjectURL(await res.blob());
    } catch { /* picture is optional here */ }
    $('form').scrollIntoView({ behavior: 'smooth' });
  }

  start();
})();
