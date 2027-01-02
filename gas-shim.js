// Menggantikan google.script.run: semua data disimpan lokal di HP, Google Sheets hanya untuk backup.
(function () {
  const DB = 'budggt_db', CFG = 'budggt_cfg';
  const $ = id => document.getElementById(id);
  const empty = () => ({ accounts: [], akunHapus: [], transactions: [], budgets: [], bills: [], goals: [], debts: [], kategori: [] });
  const load = () => { try { return JSON.parse(localStorage.getItem(DB)) || empty(); } catch (e) { return empty(); } };
  const save = d => { localStorage.setItem(DB, JSON.stringify(d)); if (window.cloudDirty) cloudDirty(); }; // cloudDirty: sync.js
  const cfg = () => { try { return JSON.parse(localStorage.getItem(CFG)) || {}; } catch (e) { return {}; } };
  // budget lama {kategori, batas} otomatis diubah ke format baru; id harus sama dengan migrasi di script.js
  const normB = b => b.cats ? b : {
    id: b.id || 'bud_' + String(b.kategori || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    nama: b.nama || String(b.kategori || '').trim(), batas: Number(b.batas) || 0, periode: 'bulanan',
    cats: b.kategori ? [String(b.kategori).trim()] : [], alert: 80
  };
  // catatan Tanya Savvy tersimpan di localStorage sendiri; ikut backup/restore lewat dua fungsi ini
  const NOTE = 'budggt_tanya_note';
  const dataBackup = () => Object.assign(load(), { catatan: localStorage.getItem(NOTE) || '' });
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2));

  // ===== logika kategori: dipakai api di bawah DAN atur.js, supaya data di layar dan di penyimpanan selalu sama =====
  const low = s => String(s == null ? '' : s).trim().toLowerCase();

  // tambah / perbarui catatan kategori; field yang tidak dikirim tetap seperti semula
  function upsertKat(d, x) {
    d.kategori = d.kategori || [];
    const nama = String(x.nama || '').trim();
    if (!nama) return;
    const jenis = x.jenis === 'Pemasukan' ? 'Pemasukan' : 'Pengeluaran';
    const i = d.kategori.findIndex(y => y.jenis === jenis && low(y.nama) === low(nama));
    const old = i > -1 ? d.kategori[i] : {};
    const item = {
      nama, jenis,
      ikon: x.ikon !== undefined ? String(x.ikon || '') : (old.ikon || ''),
      hidden: x.hidden !== undefined ? !!x.hidden : !!old.hidden
    };
    const u = x.urut !== undefined ? x.urut : old.urut;
    if (u !== undefined && u !== null && u !== '' && isFinite(Number(u))) item.urut = Number(u);
    const w = x.warna !== undefined ? x.warna : old.warna;
    if (w) item.warna = String(w);
    if (i > -1) d.kategori[i] = item; else d.kategori.push(item);
  }

  // urutan = posisi di daftar names (0, 1, 2, ...)
  function urutKat(d, jenis, names) {
    (names || []).forEach((n, i) => upsertKat(d, { nama: n, jenis, urut: i }));
  }

  // ganti nama kategori: transaksi lama, budget, dan tagihan ikut memakai nama baru (tidak ada yang hilang)
  function ubahNamaKat(d, p) {
    const jenis = p.jenis === 'Pemasukan' ? 'Pemasukan' : 'Pengeluaran', inc = jenis === 'Pemasukan';
    const lama = low(p.lama), baru = String(p.baru || '').trim();
    if (!lama || !baru) return;
    (d.transactions || []).forEach(t => {
      if (low(t.kategori) === lama && (t.jenis === 'Pemasukan') === inc) t.kategori = baru;
    });
    if (!inc) {
      (d.budgets || []).forEach(b => {
        if (Array.isArray(b.cats)) {
          const seen = {};
          b.cats = b.cats.map(c => low(c) === lama ? baru : c).filter(c => !seen[low(c)] && (seen[low(c)] = 1));
        } else if (low(b.kategori) === lama) b.kategori = baru;
      });
      (d.bills || []).forEach(b => { if (low(b.kategori) === lama) b.kategori = baru; });
    }
    d.kategori = d.kategori || [];
    if (lama !== low(baru)) {
      // nama lama disembunyikan supaya tidak muncul lagi sebagai kategori bawaan
      const o = d.kategori.find(r => r.jenis === jenis && low(r.nama) === lama);
      if (o) o.hidden = true; else d.kategori.push({ nama: String(p.lama).trim(), jenis, ikon: '', hidden: true });
    }
    upsertKat(d, { nama: baru, jenis, ikon: p.ikon, hidden: false, warna: p.warna });
    urutKat(d, jenis, p.order);
  }
  window.KatLogic = { upsertKat, urutKat, ubahNamaKat };

  async function remote(action, extra) {
    const c = cfg();
    if (!c.url || !c.token) throw new Error('Isi URL & token backup di menu Preferensi dulu');
    const r = await fetch(c.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ token: c.token, profil: c.profil || '', action }, extra))
    });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || 'Gagal');
    return j;
  }

  const api = {
    setDesainDompet(id, desain) { const d = load(), a = d.accounts.find(x => x.id === id); if (a) { a.desain = desain; save(d); } },
    setGeserGaji(n) { const d = load(); d.geserGaji = Math.min(31, Math.max(0, Number(n) || 0)); save(d); },
    getFullData() {
      const d = load();
      const accountSummary = d.accounts.map(a => {
        let s = Number(a.saldoAwal) || 0;
        d.transactions.forEach(t => {
          if (t.rekeningId === a.id) s += (t.jenis === 'Pemasukan' ? 1 : -1) * (Number(t.jumlah) || 0);
        });
        return { id: a.id, nama: a.nama, jenis: a.jenis, nomor: a.nomor || '', saldoAkhir: s };
      });
      return { user: 'Pengguna', geserGaji: d.geserGaji || 0, accounts: d.accounts, akunHapus: d.akunHapus || [], accountSummary, transactions: d.transactions, budgets: (d.budgets || []).map(normB), bills: d.bills || [], goals: d.goals || [], debts: d.debts || [], kategori: d.kategori || [] };
    },
    addAccount(a) {
      const d = load();
      d.accounts.push({ id: uid(), nama: a.nama, jenis: a.jenis, nomor: a.nomor || '', saldoAwal: Number(a.saldoAwal) || 0 });
      save(d);
    },
    // rekening dihapus, tapi transaksinya TETAP ada (riwayat dan laporan utuh); nama rekening disimpan di akunHapus
    deleteAccount(id) {
      const d = load();
      const a = d.accounts.find(x => x.id === id);
      if (a) {
        d.akunHapus = (d.akunHapus || []).filter(x => x.id !== id)
          .concat([{ id: a.id, nama: a.nama, jenis: a.jenis, nomor: a.nomor || '', saldoAwal: Number(a.saldoAwal) || 0 }]);
      }
      d.accounts = d.accounts.filter(x => x.id !== id);
      save(d);
    },
    updateAccount(a) {
      const d = load();
      const i = d.accounts.findIndex(x => x.id === a.id);
      if (i > -1) {
        d.accounts[i] = Object.assign({}, d.accounts[i], { id: a.id, nama: a.nama, jenis: a.jenis, nomor: a.nomor || '', saldoAwal: Number(a.saldoAwal) || 0 }); // Object.assign: desain kartu tidak hilang saat ubah
        save(d);
      }
    },

    addTransfer(p) {
      const d = load();
      [p.masuk, p.keluar].forEach(t => d.transactions.unshift({
        id: uid(), tanggal: t.tanggal, jenis: t.jenis, kategori: t.kategori,
        keterangan: t.keterangan || '', jumlah: Number(t.jumlah) || 0, rekeningId: t.rekeningId
      }));
      save(d);
    },
    
    addTransaction(t) {
      const d = load();
      d.transactions.unshift({ id: uid(), tanggal: t.tanggal, jenis: t.jenis, kategori: t.kategori, keterangan: t.keterangan || '', jumlah: Number(t.jumlah) || 0, rekeningId: t.rekeningId });
      save(d);
    },
    updateTransaction(t) {
      const d = load();
      const i = d.transactions.findIndex(x => x.id === t.id);
      if (i > -1) { d.transactions[i] = Object.assign({}, t, { jumlah: Number(t.jumlah) || 0 }); if (!t.bulan) delete d.transactions[i].bulan; save(d); }
    },
    deleteTransaction(id) {
      const d = load();
      d.transactions = d.transactions.filter(t => t.id !== id);
      save(d);
    },
    restoreTransaction(p) { // urungkan hapus: id dan posisi asli kembali
      const d = load();
      if (d.transactions.some(t => t.id === p.t.id)) return;
      d.transactions.splice(Math.min(p.index, d.transactions.length), 0, p.t);
      save(d);
    },

    setBudget(b) {
      const d = load();
      d.budgets = (d.budgets || []).map(normB);
      const item = {
        id: b.id || uid(), nama: String(b.nama || '').trim(), batas: Number(b.batas) || 0,
        periode: b.periode === 'mingguan' ? 'mingguan' : 'bulanan', cats: (b.cats || []).map(String), alert: Number(b.alert) || 80
      };
      const i = d.budgets.findIndex(x => x.id === item.id);
      if (i > -1) d.budgets[i] = item; else d.budgets.push(item);
      save(d);
    },
    deleteBudget(id) {
      const d = load();
      d.budgets = (d.budgets || []).map(normB).filter(x => x.id !== id);
      save(d);
    },

    setBill(b) {
      const d = load();
      d.bills = d.bills || [];
      const item = {
        id: b.id || uid(), nama: String(b.nama || '').trim(), jumlah: Number(b.jumlah) || 0,
        kategori: String(b.kategori || '').trim(), rekeningId: b.rekeningId || '',
        tanggal: Math.min(31, Math.max(1, Number(b.tanggal) || 1)), lunas: b.lunas || ''
      };
      const i = d.bills.findIndex(x => x.id === item.id);
      if (i > -1) d.bills[i] = item; else d.bills.push(item);
      save(d);
    },
    deleteBill(id) {
      const d = load();
      d.bills = (d.bills || []).filter(x => x.id !== id);
      save(d);
    },

    setGoal(g) {
      const d = load();
      d.goals = d.goals || [];
      const item = {
        id: g.id || uid(), nama: String(g.nama || '').trim(), target: Number(g.target) || 0,
        terkumpul: Number(g.terkumpul) || 0, kunci: !!g.kunci
      };
      const i = d.goals.findIndex(x => x.id === item.id);
      if (i > -1) d.goals[i] = item; else d.goals.push(item);
      save(d);
    },
    setDebt(x) {
      const d = load();
      d.debts = d.debts || [];
      const item = {
        id: x.id || uid(), nama: String(x.nama || '').trim(), tipe: x.tipe === 'piutang' ? 'piutang' : 'utang',
        jumlah: Number(x.jumlah) || 0, terbayar: Number(x.terbayar) || 0, jatuh: x.jatuh || '', catatan: String(x.catatan || '').trim()
      };
      const i = d.debts.findIndex(y => y.id === item.id);
      if (i > -1) d.debts[i] = item; else d.debts.push(item);
      save(d);
    },
    setKategori(x) { // catatan kategori buatan sendiri / disembunyikan / diurutkan; kunci = jenis + nama
      const d = load();
      upsertKat(d, x);
      save(d);
    },
    setKategoriBanyak(list) { // simpan banyak catatan sekaligus (mis. urutan baru)
      const d = load();
      (list || []).forEach(x => upsertKat(d, x));
      save(d);
    },
    renameKategori(p) { // ganti nama kategori + ikut mengubah transaksi, budget, tagihan
      const d = load();
      d.budgets = (d.budgets || []).map(normB);
      ubahNamaKat(d, p);
      save(d);
    },
    deleteDebt(id) {
      const d = load();
      d.debts = (d.debts || []).filter(x => x.id !== id);
      save(d);
    },
    deleteGoal(id) {
      const d = load();
      d.goals = (d.goals || []).filter(x => x.id !== id);
      save(d);
    },
    
      async parseReceiptWithGemini(img) { return (await remote('scan', { image: img })).data; }, // butuh internet
      async tanya(p) { return (await remote('ask', p)).data; } // Tanya Savvy, butuh internet
  };

  function runner(ok, fail) {
    return new Proxy({}, {
      get(_, name) {
        if (name === 'withSuccessHandler') return f => runner(f, fail);
        if (name === 'withFailureHandler') return f => runner(ok, f);
        return (...args) => {
          Promise.resolve().then(() => api[name](...args))
            .then(r => ok && ok(r), e => (fail ? fail(e) : console.error(e)));
        };
      }
    });
  }
  window.google = { script: { run: runner() } };

  function info() {
    const c = cfg(), el = $('backupInfo');
    if (el) el.textContent = c.last ? 'Backup terakhir: ' + c.last : 'Belum pernah backup';
  }
  window.saveCfg = () => {
    const c = cfg();
    c.url = $('cfgUrl').value.trim();
    c.token = $('cfgToken').value;
    c.profil = ($('cfgProfil').value || '').trim().toLowerCase();
    localStorage.setItem(CFG, JSON.stringify(c));
    alert('Pengaturan backup tersimpan di HP ini');
  };
  window.backupNow = async () => {
    try {
      const j = await remote('backup', { data: dataBackup() });
      const c = cfg(); c.last = new Date().toLocaleString('id-ID'); c.lastTs = Date.now();
      localStorage.setItem(CFG, JSON.stringify(c));
      info();
      const n = j.n; // tidak ada = Apps Script yang berjalan masih versi lama
      alert(n ? 'Backup berhasil:\n' + n.transaksi + ' transaksi, ' + n.tagihan + ' tagihan, ' + n.rekening + ' rekening, ' + n.utang + ' utang, ' + n.goal + ' tabungan, ' + n.budget + ' budget'
        : 'Backup berhasil, TAPI server yang menjawab masih versi lama.\nURL yang dipakai HP ini berakhir dengan:\n...' + String(c.url || '').slice(-12) + '\nCocokkan dengan akhir Web app URL di Apps Script (Manage deployments). Kalau beda, tempel URL yang benar lalu Simpan Pengaturan.');
      if (window.renderBackupNag) renderBackupNag();
    } catch (e) { alert('Backup gagal: ' + e.message); }
  };
  // backup otomatis: sekali per hari, saat app dibuka / kembali ke layar depan (HP tidak bisa dijadwalkan jam 00.01 saat app tertutup)
  // ponytail: butuh app dibuka minimal sekali sehari; gagal (offline, token) cukup toast kecil, dicoba lagi 10 menit kemudian
  let autoSibuk = 0;
  const autoBackup = async () => {
    const c = cfg();
    if (!c.url || !c.token || Date.now() - autoSibuk < 600000) return;
    if (c.lastTs && new Date(c.lastTs).toDateString() === new Date().toDateString()) return;
    const d = dataBackup();
    if (!d.accounts.length && !d.transactions.length) return; // kosong: server menolak, jangan ganggu
    autoSibuk = Date.now();
    try {
      await remote('backup', { data: d });
      const k = cfg(); k.last = new Date().toLocaleString('id-ID'); k.lastTs = Date.now();
      localStorage.setItem(CFG, JSON.stringify(k));
      info();
      if (window.renderBackupNag) renderBackupNag();
      if (window.showToast) showToast('Backup otomatis berhasil', 0);
    } catch (e) { if (window.showToast) showToast('Backup otomatis gagal: ' + e.message, 1); }
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoBackup(); });

  window.restoreNow = async () => {
    if (!confirm('Data di HP akan ditimpa dengan data dari Google Sheets. Lanjut?')) return;
    try {
      const j = await remote('restore');
      if (typeof j.data.catatan === 'string') localStorage.setItem(NOTE, j.data.catatan);
      delete j.data.catatan;
      save(j.data); loadData();
      const c = k => (j.data[k] || []).length;
      alert('Restore berhasil:\n' + c('transactions') + ' transaksi, ' + c('bills') + ' tagihan, ' + c('accounts') + ' rekening, ' + c('debts') + ' utang, ' + c('goals') + ' tabungan, ' + c('budgets') + ' budget');
    } catch (e) { alert('Restore gagal: ' + e.message); }
  };

  document.addEventListener('DOMContentLoaded', () => {
    const c = cfg();
    $('cfgUrl').value = c.url || '';
    $('cfgToken').value = c.token || '';
    info();
    $('cfgProfil').value = c.profil || '';
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    setTimeout(autoBackup, 3000); // beri waktu script.js selesai memuat data

    // muat atur.js (atur kategori, hapus rekening aman) SETELAH script.js selesai, supaya index.html tidak perlu diubah
    const s = document.createElement('script');
    s.src = 'atur.js';
    document.head.appendChild(s);
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();
