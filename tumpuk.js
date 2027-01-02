// ===== DOMPET BERTUMPUK: rekening ditampilkan sebagai kartu bertumpuk; ketuk satu kartu untuk membukanya =====
// Desain tiap dompet disimpan di accounts[].desain (id di TK_DESAIN). Kartu tanpa pilihan memakai desain bawaan dari id-nya.
// ASET: isi `img` (mis. 'assets/kartu/jago.png', rasio 1.586:1) dan gambar itu dipakai menggantikan gradien `bg`.
// ponytail: tinggi kartu tetap (TK_H), tumpukan tidak dipaginasi; kalau satu grup dompet puluhan, tambahkan tombol lipat.
const TK_H = 224, TK_STRIP = 72;
const TK_DESAIN = [
  { id: 'lime',   nama: 'Lime',   bg: 'linear-gradient(135deg,#d7ff3a,#7fb800)', gelap: 1 },
  { id: 'ocean',  nama: 'Ocean',  bg: 'radial-gradient(120% 90% at 0% 100%,#22d3ee,transparent 60%),linear-gradient(160deg,#0b1220,#101b33)' },
  { id: 'sunset', nama: 'Sunset', bg: 'linear-gradient(135deg,#ff8a3d,#ef3f5a 60%,#8e2de2)' },
  { id: 'mint',   nama: 'Mint',   bg: 'linear-gradient(135deg,#0f766e,#14b8a6)' },
  { id: 'royal',  nama: 'Royal',  bg: 'linear-gradient(135deg,#1d4ed8,#0ea5e9)' },
  { id: 'noir',   nama: 'Noir',   bg: 'linear-gradient(135deg,#0a0a0a,#2b2b2b)' },
  { id: 'batik',  nama: 'Batik',  bg: 'repeating-radial-gradient(circle at 20% 30%,rgba(255,255,255,.16) 0 2px,transparent 2px 14px),linear-gradient(135deg,#ea580c,#f97316)' },
  { id: 'grape',  nama: 'Grape',  bg: 'linear-gradient(135deg,#4c1d95,#a855f7)' },
  { id: 'rose',   nama: 'Rose',   bg: 'linear-gradient(135deg,#be123c,#fb7185)' },
  { id: 'steel',  nama: 'Steel',  bg: 'linear-gradient(135deg,#475569,#94a3b8 50%,#334155)' },
  { id: 'wave',   nama: 'Wave',   bg: 'radial-gradient(90% 60% at 20% 110%,#22d3ee 0 45%,transparent 46%),linear-gradient(#0f172a,#111827)' },
  { id: 'dots',   nama: 'Dots',   bg: 'radial-gradient(rgba(255,255,255,.22) 2px,transparent 2px) 0 0/16px 16px,linear-gradient(135deg,#dc2626,#991b1b)' }
];
const tkAktif = {}; // kunci grup -> indeks kartu yang terbuka (default: paling bawah)
let tkPilihId = '';

function tkDesainDari(a, prev) { // prev: desain kartu di atasnya; bawaan dibuat beda supaya batas antar kartu tetap terlihat tanpa bayangan
  const p = TK_DESAIN.find(d => d.id === a.desain); if (p) return p;
  const h = [...String(a.id)].reduce((s, c) => s + c.charCodeAt(0), 0);
  let i = h % TK_DESAIN.length; if (prev && TK_DESAIN[i] === prev) i = (i + 1) % TK_DESAIN.length;
  return TK_DESAIN[i];
}
const tkBg = d => (d.img ? `url(${d.img}) center/cover` : d.bg);
const tkY = (i, aktif) => i * TK_STRIP + (i > aktif ? TK_H - TK_STRIP : 0);

function tumpukHtml(items, t, key) {
  const aktif = tkAktif[key] != null ? Math.min(tkAktif[key], items.length - 1) : items.length - 1;
  let prevD = null;
  return `<div class="tk-stack" id="tk-${key}" style="height:${(items.length - 1) * TK_STRIP + TK_H}px">` + items.map((a, i) => {
    const saldo = Number(a.saldoAkhir) || 0, d = tkDesainDari(a, prevD); prevD = d;
    const nomor = (a.nomor && a.nomor !== '-' && a.nomor !== 'undefined') ? a.nomor : '';
    const lbl = a.jenis === 'Bank' ? 'Nomor rekening' : (a.jenis === 'Dompet Digital' ? 'Nomor HP' : 'Keterangan');
    return `<div class="tk-kartu ${i === aktif ? 'on' : ''}" style="transform:translateY(${tkY(i, aktif)}px);z-index:${i};background:${tkBg(d)}" onclick="tkPilih('${key}', ${i})">
      <div class="tk-bar"><div class="tk-nama"><span class="tk-logo">${esc(a.nama.trim()[0] || '?').toUpperCase()}</span>${esc(a.nama)}</div><div class="tk-saldo ${saldo < 0 ? 'neg' : ''}">${format(saldo)}</div></div>
      <div class="tk-isi">
        <div class="tk-no"><small>${t.sub}${nomor ? ' · ' + lbl : ''}</small>${nomor ? esc(nomor) : ''}</div>
        <div class="tk-act">
          ${nomor ? `<button type="button" title="Salin" onclick="event.stopPropagation();copyToClipboard('${jsq(nomor)}', this)"><i class="fa fa-copy"></i></button>` : ''}
          <button type="button" title="Ubah" onclick="event.stopPropagation();openEditAcc('${a.id}')"><i class="fa fa-pen"></i></button>
          <button type="button" title="Desain" onclick="event.stopPropagation();tkBukaDesain('${a.id}')"><i class="fa fa-palette"></i></button>
          <button type="button" title="Hapus Dompet" onclick="event.stopPropagation();confirmDeleteAcc('${a.id}', '${jsq(a.nama)}')"><i class="fa fa-trash"></i></button>
        </div>
      </div></div>`;
  }).join('') + '</div>';
}

// ketuk kartu: cukup ubah kelas/posisi supaya CSS transition jalan mulus (tanpa render ulang)
function tkPilih(key, i) {
  const st = document.getElementById('tk-' + key); if (!st || tkAktif[key] === i) return;
  tkAktif[key] = i;
  [...st.children].forEach((el, j) => { el.classList.toggle('on', j === i); el.style.setProperty('--dl', Math.abs(j - i) * 22 + 'ms'); el.style.transform = `translateY(${tkY(j, i)}px)`; });
}

function tkBukaDesain(id) {
  tkPilihId = id;
  const a = (globalData.accounts || []).find(x => x.id === id); if (!a) return;
  const cur = tkDesainDari(a).id;
  document.getElementById('tkGrid').innerHTML = TK_DESAIN.map(d =>
    `<div class="tk-opt ${d.id === cur ? 'on' : ''}" onclick="tkSetDesain('${d.id}')"><div style="background:${tkBg(d)}"></div><span>${d.nama}</span></div>`).join('');
  toggleModal('modalDesain');
}
function tkSetDesain(did) {
  google.script.run.withSuccessHandler(() => { toggleModal('modalDesain'); loadData(); }).setDesainDompet(tkPilihId, did);
}
