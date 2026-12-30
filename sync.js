// ===== Sinkron antar perangkat lewat Supabase (REST langsung, tanpa library) =====
// Satu baris per akun di tabel budggt_data {user_id, data, rev}; RLS membatasi tiap akun ke barisnya sendiri.
// Alur: buka app / kembali ke app -> tarik; setelah data berubah -> kirim 4 detik kemudian; bentrok -> gabung per id.
// Backup Google Sheet (Preferensi) tetap jalan sebagai cadangan kedua.
(function () {
  const K = 'budggt_cloud', DB = 'budggt_db', NOTE = 'budggt_tanya_note', GAJI = 'budggt_gaji', SEBELUM = 'budggt_db_sebelum_sync';
  const DEF = Object.assign({ url: 'https://igkynqlquenzfjfuemvk.supabase.co', key: 'sb_publishable_34qFZKVTtIPabTyp210ZcQ_DYXvopiW' }, window.CLOUD_CFG); // CLOUD_CFG: hanya dipakai sync.test.js; // kunci publishable memang publik; yang menjaga data adalah RLS di tabel
  const $ = id => document.getElementById(id);
  const st = () => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch (e) { return {}; } };
  const put = o => localStorage.setItem(K, JSON.stringify(Object.assign(st(), o)));
  const base = () => (DEF.url || st().url || '').replace(/\/+$/, '').replace(/\/(rest|auth)\/v1$/, ''); // tahan kalau yang ditempel berakhiran /rest/v1/
  const anon = () => DEF.key || st().key || '';

  async function http(path, o) {
    o = o || {};
    const r = await fetch(base() + path, {
      method: o.method || 'GET',
      // kunci publishable bukan JWT: cukup di header apikey; Authorization hanya diisi token login pengguna
      headers: Object.assign({ apikey: anon(), 'Content-Type': 'application/json' }, o.token ? { Authorization: 'Bearer ' + o.token } : {}, o.prefer ? { Prefer: o.prefer } : {}),
      body: o.body ? JSON.stringify(o.body) : undefined
    });
    const t = await r.text(); let j = null;
    try { j = t ? JSON.parse(t) : null; } catch (e) {}
    if (!r.ok) throw new Error((j && (j.msg || j.error_description || j.message || j.error)) || 'HTTP ' + r.status);
    return j;
  }
  const setSes = j => put({ access: j.access_token, refresh: j.refresh_token, exp: Date.now() + Math.max(60, (j.expires_in || 3600) - 60) * 1000, uid: j.user && j.user.id || st().uid, email: j.user && j.user.email || st().email });
  async function token() {
    const s = st();
    if (!s.access) throw new Error('Belum masuk');
    if (Date.now() > s.exp) {
      try { setSes(await http('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh } })); }
      catch (e) { put({ access: '' }); throw new Error('Sesi habis, masuk lagi'); }
    }
    return st().access;
  }

  // ----- data lokal <-> cloud -----
  const snap = () => { const d = JSON.parse(localStorage.getItem(DB) || 'null') || {}; d._x = { catatan: localStorage.getItem(NOTE) || '', gaji: localStorage.getItem(GAJI) || '' }; return d; };
  const kosong = d => !(d.accounts || []).length && !(d.transactions || []).length;
  const LISTS = ['accounts', 'akunHapus', 'transactions', 'budgets', 'bills', 'goals', 'debts'];
  // gabung dua salinan: semua id dari kedua sisi; id yang sama, versi `lokal` (yang baru diubah di sini) yang dipakai
  // ponytail: yang dihapus di satu sisi bisa muncul lagi; kalau mengganggu, tambah penanda hapus (tombstone) per id
  function gabung(lokal, jauh) {
    const out = Object.assign({}, jauh, lokal);
    LISTS.forEach(k => {
      const m = new Map();
      (jauh[k] || []).concat(lokal[k] || []).forEach(x => m.set(x.id, x));
      out[k] = [...m.values()];
    });
    const kk = new Map();
    (jauh.kategori || []).concat(lokal.kategori || []).forEach(x => kk.set(x.jenis + '|' + String(x.nama).toLowerCase(), x));
    out.kategori = [...kk.values()];
    const a = lokal._x || {}, b = jauh._x || {};
    out._x = { catatan: a.catatan || b.catatan || '', gaji: a.gaji || b.gaji || '' };
    return out;
  }
  function terapkan(d) {
    try { localStorage.setItem(SEBELUM, localStorage.getItem(DB) || ''); } catch (e) {} // satu salinan cadangan sebelum ditimpa
    const x = d._x || {}; d = Object.assign({}, d); delete d._x;
    localStorage.setItem(DB, JSON.stringify(d));
    if (typeof x.catatan === 'string') localStorage.setItem(NOTE, x.catatan);
    if (x.gaji) localStorage.setItem(GAJI, x.gaji);
    if (window.loadData) loadData();
  }

  // ----- sinkron -----
  let sibuk = false, timer = 0, ver = 0, terakhir = 0;
  const toast = (m, e) => { if (window.showToast) showToast(m, e ? 1 : 0); };
  async function sinkron(manual) {
    if (sibuk || !st().access && !st().refresh) return;
    sibuk = true;
    try {
      const t = await token(), uid = st().uid;
      const sama = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      for (let putaran = 0; putaran < 3; putaran++) { // ulang hanya kalau perangkat lain menulis di tengah jalan
        const rs = await http('/rest/v1/budggt_data?select=data,rev', { token: t }), r = rs && rs[0], s = st(), lokal = snap();
        if (!r) { // belum ada di cloud: kirim data perangkat ini (kalau ada isinya)
          if (!kosong(lokal)) await http('/rest/v1/budggt_data', { method: 'POST', token: t, prefer: 'return=minimal', body: { user_id: uid, data: lokal, rev: 1 } });
          put({ rev: kosong(lokal) ? undefined : 1, dirty: false, last: Date.now() });
          break;
        }
        let data = lokal;
        if (r.rev !== s.rev) { // cloud lebih baru dari yang terakhir kita lihat
          // pertama kali masuk, atau ada perubahan lokal yang belum terkirim: gabung; selain itu pakai cloud apa adanya
          data = !kosong(lokal) && (s.dirty || s.rev === undefined) ? gabung(lokal, r.data) : r.data; // perangkat kosong selalu ikut cloud (tidak pernah menghapus isi cloud)
          if (!sama(data, lokal)) terapkan(data);
        } else if (!s.dirty) { put({ last: Date.now() }); break; } // sama persis
        if (sama(data, r.data)) { put({ rev: r.rev, dirty: false, last: Date.now() }); break; } // tidak ada yang perlu dikirim
        const v0 = ver;
        const hasil = await http('/rest/v1/budggt_data?user_id=eq.' + uid + '&rev=eq.' + r.rev, { method: 'PATCH', token: t, prefer: 'return=representation', body: { data, rev: r.rev + 1, updated_at: new Date().toISOString() } });
        if (!hasil || !hasil.length) { put({ rev: r.rev - 1 }); continue; } // keduluan perangkat lain: ulangi dari awal (rev - 1 memaksa jalur gabung)
        put({ rev: r.rev + 1, dirty: ver !== v0, last: Date.now() });
        if (ver !== v0) schedule();
        break;
      }
      info(); if (manual) toast('Sinkron selesai');
    } catch (e) { info(e.message); if (manual) toast('Sinkron gagal: ' + e.message, 1); }
    sibuk = false;
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(() => sinkron(), 4000); }
  window.cloudDirty = () => { if (!st().access && !st().refresh) return; ver++; put({ dirty: true }); schedule(); };

  // ----- tampilan di Preferensi -----
  function info(err) {
    const s = st(), masuk = !!(s.access || s.refresh);
    if (!$('cloudIn')) return;
    $('cloudIn').classList.toggle('hidden', !masuk);
    $('cloudLogin').classList.toggle('hidden', masuk);
    $('cloudCfg').classList.toggle('hidden', !!DEF.url);
    $('cloudInfo').textContent = masuk ? s.email + ' · ' + (err ? 'gagal: ' + err : s.last ? 'terakhir sinkron ' + new Date(s.last).toLocaleString('id-ID') : 'belum sinkron') : '';
  }
  window.cloudMasuk = async daftar => {
    try {
      if (!DEF.url) put({ url: $('cloudUrl').value.trim(), key: $('cloudKey').value.trim() });
      if (!base() || !anon()) throw new Error('Isi Project URL dan anon key dulu');
      const j = await http(daftar ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password', { method: 'POST', body: { email: $('cloudEmail').value.trim(), password: $('cloudPass').value } });
      if (!j.access_token) throw new Error('Cek email untuk konfirmasi, lalu masuk lagi');
      put({ rev: undefined, dirty: false }); setSes(j);
      $('cloudPass').value = '';
      info(); await sinkron(true);
    } catch (e) { alert('Gagal: ' + e.message); }
  };
  window.cloudKeluar = () => { if (confirm('Keluar dari akun cloud? Data di perangkat ini tetap ada.')) { put({ access: '', refresh: '', rev: undefined, dirty: false }); info(); } };
  window.cloudSinkron = () => sinkron(true);

  document.addEventListener('DOMContentLoaded', () => {
    if ($('cloudUrl')) { $('cloudUrl').value = st().url || ''; $('cloudKey').value = st().key || ''; }
    info(); setTimeout(() => sinkron(), 2500);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - terakhir > 20000) { terakhir = Date.now(); sinkron(); } });
  window.addEventListener('online', () => sinkron());
  // ponytail: cek cloud tiap 30 detik selama layar terlihat (bukan realtime); Supabase Realtime kalau butuh seketika
  setInterval(() => { if (document.visibilityState === 'visible') sinkron(); }, 30000);
  if (typeof module !== 'undefined') module.exports = { gabung };
})();
