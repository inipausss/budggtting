// Cek cepat sinkron: node sync.test.js  (server Supabase palsu di memori, dua "perangkat" dengan localStorage terpisah)
const http = require('http'), vm = require('vm'), fs = require('fs'), assert = require('assert');
let row = null, rows = 0; // satu akun saja
const srv = http.createServer((q, s) => {
  let b = ''; q.on('data', c => b += c); q.on('end', () => {
    const j = b ? JSON.parse(b) : null, send = (c, o) => { s.writeHead(c, { 'Content-Type': 'application/json' }); s.end(o === undefined ? '' : JSON.stringify(o)); };
    if (q.url.startsWith('/auth/v1/signup') || q.url.includes('grant_type=password')) return send(200, { access_token: 'tok', refresh_token: 'r', expires_in: 3600, user: { id: 'u1', email: j.email } });
    if (q.headers.authorization !== 'Bearer tok') return send(401, { message: 'jwt' });
    if (q.method === 'GET') return send(200, row ? [{ data: row.data, rev: row.rev }] : []);
    if (q.method === 'POST') { row = { data: j.data, rev: j.rev }; return send(201); }
    if (q.method === 'PATCH') { const rev = +q.url.match(/rev=eq\.(\d+)/)[1]; if (!row || row.rev !== rev) return send(200, []); row = { data: j.data, rev: j.rev }; return send(200, [row]); }
  });
});
const device = port => {
  const ls = {}, el = { cloudEmail: { value: 'a@b.c' }, cloudPass: { value: 'x' }, cloudUrl: { value: 'http://localhost:' + port }, cloudKey: { value: 'anon' } };
  const ctx = { console, fetch, setTimeout, clearTimeout, setInterval: () => 0, alert: m => { throw new Error(m); }, confirm: () => true, Date,
    localStorage: { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: k => delete ls[k] },
    document: { addEventListener() {}, getElementById: id => el[id] }, window: { addEventListener() {}, CLOUD_CFG: { url: 'http://localhost:' + port, key: 'anon' } }, loadData: () => { ctx.reloaded = (ctx.reloaded || 0) + 1; } };
  ctx.window.loadData = ctx.loadData; ctx.window.cloudDirty = undefined;
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(__dirname + '/sync.js', 'utf8'), ctx);
  ctx.ls = ls; ctx.dirty = () => ctx.window.cloudDirty();
  ctx.db = () => JSON.parse(ls.budggt_db || '{}');
  ctx.setDb = d => { ls.budggt_db = JSON.stringify(d); };
  return ctx;
};
const wait = ms => new Promise(r => setTimeout(r, ms));
srv.listen(0, async () => {
  const port = srv.address().port;
  try {
    const A = device(port), B = device(port);
    A.setDb({ accounts: [{ id: 'a1', nama: 'BCA' }], transactions: [{ id: 't1', jumlah: 5 }] });
    await A.window.cloudMasuk(true);                       // daftar: data A naik ke cloud
    assert.equal(row.rev, 1); assert.equal(row.data.transactions.length, 1);
    await B.window.cloudMasuk(false);                      // perangkat kosong masuk: ambil data cloud
    assert.equal(B.db().transactions[0].id, 't1'); assert.equal(B.reloaded, 1);
    A.setDb(Object.assign(A.db(), { transactions: [{ id: 't1', jumlah: 5 }, { id: 't2', jumlah: 7 }] })); A.dirty();
    await wait(4300);                                      // kirim otomatis 4 detik setelah berubah
    assert.equal(row.rev, 2);
    await B.window.cloudSinkron();                         // B tidak punya perubahan: ikut cloud
    assert.equal(B.db().transactions.length, 2);
    // bentrok: A dan B sama-sama mengubah dari rev 2
    A.setDb(Object.assign(A.db(), { transactions: A.db().transactions.concat([{ id: 'tA', jumlah: 1 }]) })); A.dirty(); await wait(4300); assert.equal(row.rev, 3);
    B.setDb(Object.assign(B.db(), { transactions: B.db().transactions.concat([{ id: 'tB', jumlah: 2 }]) })); B.dirty(); await wait(4300);
    const ids = row.data.transactions.map(t => t.id).sort().join();
    assert.equal(ids, 't1,t2,tA,tB'); assert.equal(row.rev, 4);   // digabung, tidak ada yang hilang
    assert.equal(B.db().transactions.length, 4);
    assert(B.ls.budggt_db_sebelum_sync);                   // salinan sebelum ditimpa tersimpan
    console.log('sync ok');
  } catch (e) { console.error('GAGAL', e); process.exitCode = 1; }
  srv.close();
});
