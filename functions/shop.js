/* רשימת קניות (kniyot): מחירים מהרשתות ותזכורות.
   shopPrices: כל שעה מוריד את קובץ המחירים המלא האחרון מכל רשת (חוק שקיפות המחירים), מוצא לכל מוצר בקטלוג את המחיר
   בכל רשת ושומר ב-shopPrices/current. אותו מוצר (אותו ברקוד) בכל הרשתות כשאפשר, אחרת המחיר הטיפוסי (חציון).
   shopRemindTick: כל 5 דקות שולח את התזכורות שהגיע זמנן לכל חברי הרשימה. */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const zlib = require("zlib");
const { Writable } = require("stream");
const CAT = require("./shop-catalog");
if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();

const UA = { "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36" };
async function get(url, asJson) {
  let r;
  try { r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(90000), redirect: "follow" }); }
  catch (e) { throw new Error(((e.cause && (e.cause.code || e.cause.message)) || e.message) + " " + url.replace(/^https?:\/\//, "").slice(0, 40)); }
  if (!r.ok) throw new Error("HTTP " + r.status + " " + url.slice(0, 80));
  return asJson === "buf" ? Buffer.from(await r.arrayBuffer()) : asJson ? r.json() : r.text();
}
const ent = s => s.replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const sizeOf = s => { const m = /([\d.,]+)\s*(B|KB|MB|GB)?/i.exec(String(s || "")); if (!m) return 0; return parseFloat(m[1].replace(",", "")) * ({ B: 1, KB: 1024, MB: 1048576, GB: 1073741824 }[(m[2] || "B").toUpperCase()]); };
// file name ...-<store>-<yyyymmddhhmm>... → {store, ts}
function meta(name) {
  const m = /pricefull\d*-(\d+)-(\d{12})/i.exec(name) || /-(\d+)-(\d{12})/.exec(name);
  return m ? { store: String(+m[1]), ts: +m[2] } : { store: "", ts: 0 };
}
// newest batch, then the biggest file (a big branch carries more products)
function pick(files) {
  files = files.map(f => Object.assign({}, f, meta(f.name))).filter(f => f.name);
  if (!files.length) throw new Error("אין קובץ מחירים");
  const top = Math.max(...files.map(f => f.ts));
  const recent = files.filter(f => top - f.ts <= 20000); // ~2 days in yyyymmddhhmm
  recent.sort((a, b) => (b.size || 0) - (a.size || 0) || b.ts - a.ts);
  return recent[0];
}
function decode(buf) {
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
  else if (buf[0] === 0x50 && buf[1] === 0x4b) { const Z = require("adm-zip"); const z = new Z(buf); const e = z.getEntries().find(x => !x.isDirectory); buf = e.getData(); }
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString("utf16le");
  const head = buf.slice(0, 200).toString("latin1");
  if (/windows-1255/i.test(head)) return new TextDecoder("windows-1255").decode(buf);
  return buf.toString("utf8").replace(/^﻿/, "");
}

/* ---------- sources ---------- */
async function cerberus(user) {
  const ftp = require("basic-ftp");
  const c = new ftp.Client(90000);
  try {
    await c.access({ host: "url.retail.publishedprices.co.il", user, password: "", secure: true, secureOptions: { rejectUnauthorized: false } });
    const all = await c.list();
    const f = pick(all.filter(x => /^pricefull/i.test(x.name)).map(x => ({ name: x.name, size: x.size })));
    const parts = [];
    await c.downloadTo(new Writable({ write(ch, e, cb) { parts.push(ch); cb(); } }), f.name);
    return { buf: Buffer.concat(parts), f };
  } finally { c.close(); }
}
async function shufersal(sub) {
  const found = [];
  for (let p = 1; p <= 25 && found.length < 6; p++) {
    const html = await get("https://prices.shufersal.co.il/FileObject/UpdateCategory?catID=2&storeId=0&page=" + p);
    const rows = html.split(/<tr[\s>]/i).slice(1);
    if (!rows.length) break;
    for (const r of rows) {
      const h = /href="([^"]+)"/i.exec(r); if (!h) continue;
      const txt = ent(r.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
      if (!sub.test(txt)) continue;
      const url = ent(h[1]);
      const nm = (/(PriceFull[^.?"\s]*)/i.exec(url) || /(PriceFull\S*)/i.exec(txt) || [])[1] || "";
      found.push({ name: nm, url, size: sizeOf((/([\d.,]+\s*(KB|MB|B))/i.exec(txt) || [])[1]) });
    }
  }
  const f = pick(found);
  return { buf: await get(f.url, "buf"), f };
}
async function carrefour() {
  const base = "https://prices.carrefour.co.il";
  const html = await get(base + "/");
  const path = ((/const\s+path\s*=\s*['"]?([^'";\n]*)/.exec(html) || [])[1] || "").trim();
  const arr = JSON.parse((/const\s+files\s*=\s*(\[[\s\S]*?\]);?\s*\n/.exec(html) || [])[1] || "[]");
  const f = pick(arr.filter(x => /^pricefull/i.test(x.name)).map(x => ({ name: x.name, size: x.size })));
  return { buf: await get(base + "/" + (path ? path.replace(/^\.?\/?/, "") + "/" : "") + f.name, "buf"), f };
}
async function laib(edi) {
  const arr = await get("https://laibcatalog.co.il/webapi/api/getfiles?edi=" + edi, true);
  const f = pick((arr || []).filter(x => /pricefull/i.test(x.fileName || "")).map(x => ({ name: x.fileName, size: sizeOf(x.fileSize) })));
  return { buf: await get("https://laibcatalog.co.il/webapi/" + edi + "/" + f.name, "buf"), f };
}
async function hazi() {
  const found = [];
  const day = n => new Date(Date.now() + 2 * 3600e3 - n * 864e5).toISOString().slice(0, 10);
  for (const d of [day(0), day(1)]) {
    for (let p = 1; p <= 12; p++) {
      const html = await get("https://shop.hazi-hinam.co.il/Prices?d=" + d + "&t=1&f=null" + (p > 1 ? "&p=" + p : ""));
      const rows = html.split(/<tr[\s>]/i).slice(1).filter(r => /<td/i.test(r));
      if (!rows.length) break;
      for (const r of rows) {
        const td = r.split(/<td[\s>]/i).slice(1).map(c => c.split(/<\/td>/i)[0]);
        const txt = i => ent((td[i] || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
        const nm = txt(2); if (!/price/i.test(nm) || /promo|store/i.test(nm)) continue;
        const h = /href="([^"]+)"/i.exec(td[5] || "") || /href="([^"]+)"/i.exec(r); if (!h) continue;
        const u = ent(h[1]);
        found.push({ name: nm, url: u.startsWith("http") ? u : "https://shop.hazi-hinam.co.il" + (u.startsWith("/") ? "" : "/") + u, size: sizeOf(txt(4) + " KB"), full: /pricefull/i.test(nm) });
      }
      if (!/pagination/i.test(html)) break;
    }
    if (found.length) break;
  }
  if (!found.length) throw new Error("אין קובץ מחירים בעמוד של חצי חינם");
  const full = found.filter(f => f.full);
  const f = pick(full.length ? full : found);
  return { buf: await get(f.url, "buf"), f };
}
const SOURCES = {
  rami: () => cerberus("RamiLevi"),
  osher: () => cerberus("osherad"),
  yoh: () => cerberus("yohananof"),
  tiv: () => cerberus("TivTaam"),
  keshet: () => cerberus("Keshet"),
  deal: () => shufersal(/דיל/),
  sheli: () => shufersal(/שלי/),
  carrefour: () => carrefour(),
  victory: () => laib("7290696200003"),
  mahsanei: () => laib("7290661400001"),
  hazi: () => hazi()
};

/* ---------- parsing & matching ---------- */
const RX = CAT.ITEMS.map(i => ({ key: i.name, m: new RegExp(i.m), x: i.x ? new RegExp(i.x) : null, w: i.w }));
const ANY = new RegExp(CAT.ITEMS.map(i => "(?:" + i.m + ")").join("|"));
const TAG = {}; for (const t of ["ItemCode", "ItemName", "ItemNm", "ItemPrice", "bIsWeighted", "ManufacturerItemDescription"]) TAG[t] = new RegExp("<" + t + ">([^<]*)</" + t + ">", "i");
function parse(xml) {
  const out = [];
  const re = /<(Item|Product)>([\s\S]*?)<\/\1>/gi; let m;
  while ((m = re.exec(xml))) {
    const b = m[2], g = t => { const r = TAG[t].exec(b); return r ? r[1].trim() : ""; };
    const name = ent(g("ItemName") || g("ItemNm") || g("ManufacturerItemDescription")).replace(/\s+/g, " ").trim();
    if (!name || !ANY.test(name)) continue;
    const price = parseFloat(g("ItemPrice"));
    if (!(price > 0 && price < 3000)) continue;
    out.push({ code: g("ItemCode"), name, price, w: g("bIsWeighted") === "1" });
  }
  return out;
}
const median = a => { if (!a.length) return null; a = a.slice().sort((x, y) => x - y); const h = a.length >> 1; return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2; };
const r2 = n => Math.round(n * 100) / 100;
function compute(per) {
  const P = {}, E = {};
  const chains = Object.keys(per);
  for (const it of RX) {
    const cand = {};
    for (const ch of chains) {
      let c = per[ch].filter(p => it.m.test(p.name) && !(it.x && it.x.test(p.name)));
      if (it.w) { const ww = c.filter(p => p.w); if (ww.length) c = ww; }
      if (c.length) cand[ch] = c;
    }
    const have = Object.keys(cand); if (!have.length) continue;
    // the same barcode in as many chains as possible
    const cov = {};
    for (const ch of have) for (const p of cand[ch]) if (/^\d{12,13}$/.test(p.code)) { const k = cov[p.code] || (cov[p.code] = { ch: {}, name: p.name }); if (!(ch in k.ch)) k.ch[ch] = p.price; }
    let best = null;
    const codes = Object.entries(cov).map(([code, v]) => ({ code, n: Object.keys(v.ch).length, v }));
    const max = codes.reduce((a, c) => Math.max(a, c.n), 0);
    if (max >= 2 && max >= Math.ceil(have.length * 0.5)) {
      const tops = codes.filter(c => c.n === max);
      const avg = c => Object.values(c.v.ch).reduce((a, b) => a + b, 0) / c.n;
      const med = median(tops.map(avg));
      tops.sort((a, b) => Math.abs(avg(a) - med) - Math.abs(avg(b) - med));
      best = tops[0];
    }
    P[it.key] = {}; E[it.key] = { n: best ? best.v.name : "" };
    for (const ch of have) {
      if (best && ch in best.v.ch) P[it.key][ch] = r2(best.v.ch[ch]);
      else { P[it.key][ch] = r2(median(cand[ch].map(p => p.price))); E[it.key][ch] = 1; } // 1 = typical price, not the same product
    }
  }
  return { P, E };
}

async function runPrices() {
  const t0 = Date.now();
  const ref = db.doc("shopPrices/current");
  const prev = (await ref.get()).data() || {};
  const per = {}, info = {};
  // the chains with the oldest prices go first, 3 at a time
  const pc = prev.chains || {};
  const queue = Object.keys(SOURCES).sort((a, b) => ((pc[a] && pc[a].ok && pc[a].at) || 0) - ((pc[b] && pc[b].ok && pc[b].at) || 0));
  const one = async id => {
    const t1 = Date.now();
    try {
      const { buf, f } = await SOURCES[id]();
      const items = parse(decode(buf));
      if (items.length < 20) throw new Error("מעט מדי מוצרים בקובץ (" + items.length + ")");
      per[id] = items;
      info[id] = { ok: true, store: f.store || "", file: f.name, ts: f.ts || 0, n: items.length, at: Date.now() };
      console.log("shopPrices", id, "ok", items.length, Math.round((Date.now() - t1) / 1000) + "s");
    } catch (e) {
      console.warn("shopPrices", id, e && e.message, Math.round((Date.now() - t1) / 1000) + "s");
      info[id] = Object.assign({}, pc[id] || {}, { ok: false, err: String((e && e.message) || e).slice(0, 200), tried: Date.now() });
    }
  };
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      if (Date.now() - t0 > 380000) { info[id] = Object.assign({}, pc[id] || {}, { ok: false, err: "לא הספיק בסבב הזה" }); continue; }
      await Promise.race([one(id), new Promise(r => setTimeout(r, 150000))]);
      if (!info[id]) info[id] = Object.assign({}, pc[id] || {}, { ok: false, err: "ההורדה איטית מדי" });
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const { P, E } = compute(per);
  // a chain that failed this time keeps its last prices
  for (const id in info) if (!info[id].ok && prev.p) for (const k in prev.p) if (prev.p[k] && id in prev.p[k]) { (P[k] = P[k] || {})[id] = prev.p[k][id]; if (prev.e && prev.e[k] && prev.e[k][id]) (E[k] = E[k] || { n: "" })[id] = 1; }
  await ref.set({ at: Date.now(), chains: info, p: P, e: E });
  const ok = Object.values(info).filter(x => x.ok).length;
  console.log("shopPrices done", ok, "/", Object.keys(SOURCES).length, "chains", Math.round((Date.now() - t0) / 1000) + "s");
}
// runs from Tel Aviv (me-west1): several chains block servers outside Israel
const { onSchedule } = require("firebase-functions/v2/scheduler");
exports.shopPricesIL = onSchedule({ schedule: "every 60 minutes", timeZone: "Asia/Jerusalem", region: "me-west1", memory: "2GiB", timeoutSeconds: 540 }, runPrices);

/* ---------- reminders ---------- */
const DAY = 864e5;
exports.shopRemindTick = functions.pubsub.schedule("every 5 minutes").timeZone("Asia/Jerusalem").onRun(async () => {
  const now = Date.now();
  const lists = await db.collection("shopLists").where("remNext", "<=", now).get();
  for (const L of lists.docs) {
    const l = L.data(); const due = []; let next = null;
    const rems = await L.ref.collection("reminders").get();
    for (const r of rems.docs) {
      const x = r.data(); if (!x.next) continue;
      if (x.next <= now) {
        due.push(x);
        const step = x.rep === "d" ? DAY : x.rep === "w" ? 7 * DAY : 0;
        let n = step ? x.next + step : null; while (n && n <= now) n += step;
        await r.ref.update({ next: n, last: now });
        if (n) next = next === null ? n : Math.min(next, n);
      } else next = next === null ? x.next : Math.min(next, x.next);
    }
    await L.ref.update({ remNext: next });
    if (!due.length) continue;
    let left = 0; try { left = (await L.ref.collection("items").where("arch", "==", false).where("done", "==", false).count().get()).data().count; } catch (_) {}
    const members = (l.members || []).slice(0, 100), toks = [];
    for (let i = 0; i < members.length; i += 30) {
      const s = await db.collection("shopPush").where("uid", "in", members.slice(i, i + 30)).get();
      s.forEach(d => { if (d.data().token) toks.push({ ref: d.ref, token: d.data().token }); });
    }
    for (const x of due) {
      if (!toks.length) break;
      const body = (x.text || "תזכורת לקניות") + (left ? " · עוד " + left + " פריטים ברשימה" : "");
      const res = await admin.messaging().sendEach(toks.map(t => ({ token: t.token, data: { title: l.title || "רשימת קניות", body, hash: "l/" + L.id, tag: "rem-" + L.id }, webpush: { headers: { Urgency: "high", TTL: "43200" } } })));
      await Promise.all(res.responses.map((r, j) => (!r.success && r.error && /not-registered|invalid-registration-token|invalid-argument/.test(r.error.code || "")) ? toks[j].ref.delete().catch(() => null) : null));
    }
  }
});
