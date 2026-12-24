/* התראות Push: כשנכנס משהו חדש למסד הנתונים, נשלחת התראה לטלפונים של המפקדים שהוא שייך למסגרת שלהם.
   זה עובד גם כשהאפליקציה סגורה (גם באייפון). כל טלפון שהפעיל התראות שומר את עצמו ב-pushTokens. */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
admin.initializeApp();
const db = admin.firestore();
const LV = ["b", "g", "p", "m", "k"];

// is a document of unit U inside the commander's unit (path + depth)?
const inScope = (U, tokUnit, depth) => !!U && !!tokUnit && depth > 0 && LV.slice(0, depth).every(k => (U[k] || "") === (tokUnit[k] || ""));
const fmt = k => { if (!k) return ""; const [, m, d] = String(k).split("-"); return Number(d) + "." + Number(m); };
const range = r => { const a = r.from || r.date || "", b = r.to || ""; return a ? fmt(a) + (b && b !== a ? "–" + fmt(b) : "") : ""; };
async function nameOf(d) {
  if (d.soldierId) { try { const s = await db.doc("soldiers/" + d.soldierId).get(); if (s.exists && s.data().name) return s.data().name; } catch (_) {} }
  return d.sname || d.ownerName || d.name || "";
}
const join = (...a) => a.filter(Boolean).join(" · ");

// kind = the notification type (each commander can turn types off in the app); unit = whose it is; skipUid = who did it
async function send(kind, title, body, hash, unit, skipUid, opt = {}) {
  const snap = opt.onlyUid ? await db.collection("pushTokens").where("uid", "==", opt.onlyUid).get() : await db.collection("pushTokens").get();
  const out = [];
  snap.forEach(d => {
    const x = d.data();
    if (!x.token) return;
    if (!opt.force && (!x.on || (x.t && x.t[kind] === false))) return;
    if (skipUid && x.uid === skipUid) return;
    if (!opt.onlyUid) {
      if (!inScope(unit, x.unit, x.depth || 0)) return;
      if (opt.maxDepth && (x.depth || 0) > opt.maxDepth) return;
    }
    out.push({ ref: d.ref, msg: { token: x.token,
      data: Object.assign({ title: String(title), body: String(body || "").slice(0, 300), hash: hash || "", tag: kind }, opt.data || {}),
      webpush: { headers: { Urgency: "high", TTL: "86400" } } } });
  });
  const tot = { n: out.length, ok: 0, fail: 0, err: "" };
  if (!out.length) return tot;
  for (let i = 0; i < out.length; i += 500) {
    const part = out.slice(i, i + 500);
    const res = await admin.messaging().sendEach(part.map(x => x.msg));
    tot.ok += res.successCount; tot.fail += res.failureCount;
    res.responses.forEach(r => { if (!r.success && r.error && !tot.err) tot.err = r.error.code || r.error.message || ""; });
    // phones that uninstalled / turned notifications off: forget them
    await Promise.all(res.responses.map((r, j) => {
      const c = (!r.success && r.error && r.error.code) || "";
      return /not-registered|invalid-registration-token|invalid-argument/.test(c) ? part[j].ref.delete().catch(() => null) : null;
    }));
  }
  return tot;
}

// a new בקש"צ waiting for approval → commanders who can approve (platoon and up)
exports.pushRequestNew = functions.firestore.document("requests/{id}").onCreate(async snap => {
  const d = snap.data();
  if (d.status !== "pending") return;
  // "act": the phone shows אישור / דחייה buttons on the notification itself (one tap, Android)
  await send("rq", 'בקש"צ חדש ממתין לאישור', join(await nameOf(d), range(d), d.reason), "reqs", d.unit, d.addedBy, { maxDepth: 4, data: { act: "rq", id: snap.id, col: "requests", doc: snap.id } });
});
// approved / rejected → the one who submitted it
exports.pushRequestDecided = functions.firestore.document("requests/{id}").onUpdate(async ch => {
  const a = ch.before.data(), d = ch.after.data();
  if (a.status === d.status || d.status === "pending" || !d.addedBy || d.addedBy === "link" || d.addedBy === d.decidedBy) return;
  await send("mine", d.status === "approved" ? '✅ הבקש"צ אושר' : '❌ הבקש"צ נדחה', join(await nameOf(d), range(d)), "reqs", d.unit, null, { onlyUid: d.addedBy, data: { col: "requests", doc: ch.after.id } });
});

exports.pushEventNew = functions.firestore.document("events/{id}").onCreate(async snap => {
  const d = snap.data();
  if (d.kind === "med" && d.status === "pending") return send("md", "פנייה רפואית חדשה", join(await nameOf(d), d.reason || d.title), "med", d.unit, d.addedBy, { maxDepth: 4, data: { col: "events", doc: snap.id } });
  if (d.kind === "task" && d.pri === 1) return send("tk", "משימה דחופה חדשה", join(d.title, d.who ? "באחריות " + d.who : ""), "tasks", d.unit, d.addedBy, { data: { col: "events", doc: snap.id } });
  if (d.kind === "nudge") return send("ng", String(d.title || "התראה"), d.body || "", "", d.unit, d.addedBy);
  if (d.kind === "wear") return send("wr", "דיווח בלאי חדש", join(await nameOf(d), d.item) + (d.via === "link" ? " (מהקישור)" : ""), "wear", d.unit, d.addedBy, { data: { col: "events", doc: snap.id } });
});

const newFaults = (a, d, uid) => { const was = new Set((a.faults || []).map(f => f.id)); return (d.faults || []).filter(f => !f.fixed && !was.has(f.id)); };
const VK = { nmr: 'נמ"ר', tank: "טנק", veh: "רכב" };
exports.pushVehicleFault = functions.firestore.document("events/{id}").onUpdate(async ch => {
  const a = ch.before.data(), d = ch.after.data();
  if (!VK[d.kind]) return;
  const nw = newFaults(a, d);
  if (!nw.length) return;
  await send("vf", 'תקלה חדשה בכלי (נמ"ר, טנק, רכב)', VK[d.kind] + " " + (d.num || "") + ": " + nw.map(f => f.desc).join(" · "), d.kind + "-" + ch.after.id, d.unit, nw[0].by, { data: { col: "events", doc: ch.after.id } });
});
exports.pushWeaponFault = functions.firestore.document("weapons/{id}").onUpdate(async ch => {
  const a = ch.before.data(), d = ch.after.data();
  const nw = newFaults(a, d);
  if (!nw.length) return;
  await send("wp", 'תקלה חדשה באמל"ח', join(d.type, d.num) + ": " + nw.map(f => f.desc).join(" · "), "weapons", d.unit, nw[0].by, { data: { col: "weapons", doc: ch.after.id } });
});

// soldiers through the links: personal details, or a פער from a report form
exports.pushSelfInfo = functions.firestore.document("selfInfo/{id}").onCreate(async snap => {
  const d = snap.data();
  if (d.kind === "form") {
    const txt = [d.form || "", [(d.ans || []).join(", "), d.note || ""].filter(Boolean).join(" – ")].filter(Boolean).join(": ");
    return send("gl", "פער חדש דרך הקישור", join(d.name, txt), "gaps", d.unit, null);
  }
  return send("si", "חייל מילא פרטים אישיים בקישור", join(d.name, d.pid ? "מ.א " + d.pid : ""), "soldiers", d.unit, null);
});

// test from the app (admin only, see the rules): a real push to one commander's phones, the result is written back
exports.pushTest = functions.firestore.document("pushTests/{id}").onCreate(async snap => {
  const d = snap.data();
  let r = { n: 0, ok: 0, fail: 0, err: "" };
  // the developer can write his own notification; without a title it's a test
  const title = typeof d.title === "string" && d.title.trim() ? d.title.trim().slice(0, 80) : "🔔 התראת בדיקה";
  const body = typeof d.title === "string" && d.title.trim() ? String(d.body || "").slice(0, 300) : "אם רואים את זה, ההתראות מהשרת עובדות בטלפון הזה";
  try { r = await send("test", title, body, "", null, null, { onlyUid: d.to, force: true }); }
  catch (e) { r.err = String(e && (e.code || e.message) || e); }
  await snap.ref.update({ done: true, n: r.n, ok: r.ok, fail: r.fail, err: r.err || "" });
});

// quick roll call on the home screen: when the last one is marked, tell everyone ("כולם עלו לאוטובוס")
const allDone = d => { const ids = d.ids || [], dn = d.done || {}; return ids.length > 0 && ids.every(id => dn[id]); };
const PAST = [[/^עלייה ל/, "עלו ל"], [/^חזרה /, "חזרו "], [/^קבלת /, "קיבלו "], [/^הגעה ל?/, "הגיעו "], [/^ספירת /, "נספרו ב"]];
const past = t => { t = String(t || ""); for (const [r, v] of PAST) if (r.test(t)) return t.replace(r, v); return ""; };
exports.pushChkDone = functions.firestore.document("events/{id}").onUpdate(async ch => {
  const a = ch.before.data(), d = ch.after.data();
  if (d.kind !== "chk" || allDone(a) || !allDone(d) || (d.until || 0) < Date.now()) return;
  const p = past(d.title);
  await send("ck", p ? "✓ כולם " + p : "✓ " + (d.title || "הסימון") + ": כולם סומנו", (d.ids || []).length + " מתוך " + (d.ids || []).length + " סומנו", "attend", d.unit, d.lastBy || null, { data: { col: "events", doc: ch.after.id } });
});

// a new account joined the app → only the developer's phones. The server checks the account itself, not the flag the phone sent
const crypto = require("crypto");
const DEV_HASH = "9fb43dd0e84efbf52e89473b7a160164aafe7744308a9c39555050be2578c7ce";
const LVN = [["b", "חטיבה"], ["g", "גדוד"], ["p", "פלוגה"], ["m", "מחלקה"], ["k", "כיתה"]];
exports.pushNewMember = functions.firestore.document("members/{id}").onCreate(async (snap, ctx) => {
  const d = snap.data() || {};
  const toks = await db.collection("pushTokens").where("adm", "==", true).get();
  const uids = [...new Set(toks.docs.map(x => x.data().uid).filter(Boolean))];
  const devs = [];
  for (const u of uids) {
    try { const r = await admin.auth().getUser(u);
      if (r.emailVerified && r.email && crypto.createHash("sha256").update(r.email.toLowerCase()).digest("hex") === DEV_HASH) devs.push(u); } catch (_) {}
  }
  if (!devs.length) return;
  let where = "";
  if (d.unitId) { try { const u = (await db.doc("units/" + d.unitId).get()).data();
    if (u && u.path) where = LVN.slice(0, u.depth || 5).map(([k, n]) => u.path[k] ? n + " " + u.path[k] : "").filter(Boolean).join(" · "); } catch (_) {} }
  const body = [d.name || "בלי שם", d.title && d.title !== "כללי" ? d.title : "", where].filter(Boolean).join(" · ");
  for (const u of devs) await send("nu", "👤 משתמש חדש נרשם", body, "stats", null, null, { onlyUid: u });
});

// daily backup of the whole database to a private bucket (kept 14 days by the bucket's lifecycle rule)
exports.dailyBackup = functions.pubsub.schedule("0 3 * * *").timeZone("Asia/Jerusalem").onRun(async () => {
  const { v1 } = require("@google-cloud/firestore");
  const client = new v1.FirestoreAdminClient();
  const project = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId;
  const day = new Date().toISOString().slice(0, 10);
  const [op] = await client.exportDocuments({
    name: client.databasePath(project, "(default)"),
    outputUriPrefix: "gs://" + project + "-backups/" + day,
    collectionIds: []
  });
  console.log("backup started", op.name);
});

// Android lock-screen status: every 15 minutes (06:00–23:45) a silent "tick" to the phones that turned it on,
// so the schedule's "now / next" line moves on even while the app is closed. The phone builds the text itself.
exports.statusTick = functions.pubsub.schedule("*/15 6-23 * * *").timeZone("Asia/Jerusalem").onRun(async () => {
  const snap = await db.collection("pushTokens").where("st", "==", true).get();
  const out = [];
  snap.forEach(d => { const x = d.data(); if (x.token) out.push({ ref: d.ref, msg: { token: x.token, data: { kind: "tick" }, webpush: { headers: { Urgency: "normal", TTL: "600" } } } }); });
  for (let i = 0; i < out.length; i += 500) {
    const part = out.slice(i, i + 500);
    const res = await admin.messaging().sendEach(part.map(x => x.msg));
    await Promise.all(res.responses.map((r, j) => {
      const c = (!r.success && r.error && r.error.code) || "";
      return /not-registered|invalid-registration-token/.test(c) ? part[j].ref.delete().catch(() => null) : null;
    }));
  }
  console.log("status ticks", out.length);
});

/* ================= לוח השנה (yaakovel10-hash.github.io/Luach): חיבור קבוע ליומן גוגל =================
   גוגל נותן לדף בדפדפן גישה לשעה בלבד. כאן השרת שומר מפתח רענון (מוצפן בסיסמה שנמצאת רק בטלפון)
   ומחדש את הגישה בלי שהמשתמש יצטרך להתחבר שוב. ההגדרה: bash tools/gcal.sh ב-Cloud Shell. */
const GC_BASE = "https://us-central1-soldier-management-76628.cloudfunctions.net";
const GC_ORIGIN = "https://yaakovel10-hash.github.io";
const GC_SCOPES = "openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/tasks";
const gcFn = fn => functions.runWith({ secrets: ["GCAL_ID", "GCAL_SECRET"] }).https.onRequest(fn);
const gcId = sid => "gcal/" + crypto.createHash("sha256").update("id:" + sid).digest("hex");
const gcKey = sid => crypto.createHash("sha256").update("key:" + sid).digest();
function gcSeal(sid, text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", gcKey(sid), iv);
  const enc = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString("base64")).join(".");
}
function gcOpen(sid, box) {
  const [iv, tag, enc] = String(box).split(".").map(x => Buffer.from(x, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", gcKey(sid), iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}
const gcSidOk = s => /^[a-f0-9]{48,96}$/.test(String(s || ""));
function gcCors(req, res) {
  res.set("Access-Control-Allow-Origin", GC_ORIGIN); res.set("Vary", "Origin");
  res.set("Access-Control-Allow-Headers", "Content-Type"); res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") { res.status(204).send(""); return true; }
  return false;
}
async function gcGoogle(params) {
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(Object.assign({ client_id: process.env.GCAL_ID, client_secret: process.env.GCAL_SECRET }, params)) });
  return { ok: r.ok, j: await r.json().catch(() => ({})) };
}
const gcEsc = s => String(s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// 1) the app opens this; it sends the user to Google's consent page
exports.gcalStart = gcFn((req, res) => {
  const sid = String(req.query.sid || "");
  if (!gcSidOk(sid)) return res.status(400).send("bad request");
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  const p = { client_id: process.env.GCAL_ID, redirect_uri: GC_BASE + "/gcalCallback", response_type: "code", scope: GC_SCOPES,
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state: sid };
  if (req.query.hint) p.login_hint = String(req.query.hint).slice(0, 200);
  Object.entries(p).forEach(([k, v]) => u.searchParams.set(k, v));
  res.redirect(u.toString());
});

// 2) Google sends the user back here; the long-lived key is saved (encrypted)
exports.gcalCallback = gcFn(async (req, res) => {
  const page = (ok, msg) => res.status(200).set("Content-Type", "text/html; charset=utf-8").send(
    `<!DOCTYPE html><html dir="rtl" lang="he"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>לוח שנה</title></head>` +
    `<body style="margin:0;background:#000;color:#eee;font:18px system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center">` +
    `<div><div style="font-size:52px;color:${ok ? "#2fae66" : "#ff6a6a"}">${ok ? "&#10003;" : "&#10007;"}</div><p>${gcEsc(msg)}</p>` +
    `<p style="color:#999;font-size:15px">אפשר לסגור את החלון ולחזור ללוח השנה</p></div>` +
    `<script>setTimeout(function(){try{window.close()}catch(e){}},1200)</script></body></html>`);
  try {
    const { code, state, error } = req.query;
    if (error || !code || !gcSidOk(state)) return page(false, "ההתחברות בוטלה");
    const { ok, j } = await gcGoogle({ code: String(code), redirect_uri: GC_BASE + "/gcalCallback", grant_type: "authorization_code" });
    if (!ok || !j.refresh_token) return page(false, "גוגל לא נתן גישה קבועה (" + (j.error_description || j.error || "אין מפתח רענון") + ")");
    let email = "";
    try { email = JSON.parse(Buffer.from(String(j.id_token).split(".")[1], "base64url").toString()).email || ""; } catch (_) {}
    await db.doc(gcId(state)).set({ rt: gcSeal(state, j.refresh_token), at: gcSeal(state, j.access_token),
      exp: Date.now() + (Number(j.expires_in || 3600) - 120) * 1000, email: gcSeal(state, email), created: Date.now() });
    page(true, "יומן גוגל מחובר" + (email ? " – " + email : ""));
  } catch (e) { console.error("gcalCallback", e); page(false, "שגיאה בחיבור, נסה שוב"); }
});

// 3) the app asks for a fresh access token whenever it needs one (no login)
exports.gcalToken = gcFn(async (req, res) => {
  if (gcCors(req, res)) return;
  try {
    const sid = String((req.body && req.body.sid) || "");
    if (!gcSidOk(sid)) return res.status(400).json({ error: "bad" });
    const ref = db.doc(gcId(sid)), s = await ref.get();
    if (!s.exists) return res.status(404).json({ error: "none" });
    const d = s.data(), email = d.email ? gcOpen(sid, d.email) : "";
    if (d.at && d.exp > Date.now() + 60000) return res.json({ access_token: gcOpen(sid, d.at), expires_at: d.exp, email });
    const { ok, j } = await gcGoogle({ refresh_token: gcOpen(sid, d.rt), grant_type: "refresh_token" });
    if (!ok) {
      if (j.error === "invalid_grant") { await ref.delete(); return res.status(401).json({ error: "revoked" }); }
      return res.status(502).json({ error: j.error || "google" });
    }
    const exp = Date.now() + (Number(j.expires_in || 3600) - 120) * 1000;
    await ref.update({ at: gcSeal(sid, j.access_token), exp });
    res.json({ access_token: j.access_token, expires_at: exp, email });
  } catch (e) { console.error("gcalToken", e); res.status(500).json({ error: "server" }); }
});

// 4) disconnect: tell Google to cancel the key and forget it
exports.gcalLogout = gcFn(async (req, res) => {
  if (gcCors(req, res)) return;
  try {
    const sid = String((req.body && req.body.sid) || "");
    if (!gcSidOk(sid)) return res.status(400).json({ error: "bad" });
    const ref = db.doc(gcId(sid)), s = await ref.get();
    if (s.exists) {
      try { await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(gcOpen(sid, s.data().rt)), { method: "POST" }); } catch (_) {}
      await ref.delete();
    }
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: "server" }); }
});

/* ---------- לוח שנה: התראה עם התאריך העברי, נשלחת כל יום בשקיעה ---------- */
// the phone draws the notification itself; the server only wakes it at sunset
function ldSunsetMin(d) { // sunset in Jerusalem, minutes after UTC midnight (NOAA short formula)
  const lat = 31.778, lon = 35.235, rad = Math.PI / 180;
  const N = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5);
  const g = 2 * Math.PI / 365 * (N - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(dec)) - Math.tan(lat * rad) * Math.tan(dec)) / rad;
  return 720 - 4 * (lon - ha) - eq;
}
const ldId = t => crypto.createHash("sha256").update("ld:" + t).digest("hex");
exports.luachDaySub = functions.https.onRequest(async (req, res) => {
  if (gcCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).send("");
  const b = req.body || {}, t = String(b.token || ""), old = String(b.old || "");
  const db = admin.firestore();
  if (old && old !== t && old.length < 600) await db.doc("luachDay/" + ldId(old)).delete().catch(() => null);
  if (t) { if (t.length > 600) return res.status(400).send(""); await db.doc("luachDay/" + ldId(t)).set({ t, at: Date.now() }); }
  res.json({ ok: true });
});
exports.luachDayTick = functions.pubsub.schedule("*/5 15-20 * * *").timeZone("Asia/Jerusalem").onRun(async () => {
  const now = new Date(), min = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (min < ldSunsetMin(now)) return null;
  const db = admin.firestore(), day = now.toISOString().slice(0, 10), meta = db.doc("luachMeta/day");
  if (((await meta.get()).data() || {}).d === day) return null;
  await meta.set({ d: day, at: Date.now() });
  const subs = (await db.collection("luachDay").get()).docs;
  for (let i = 0; i < subs.length; i += 400) {
    const part = subs.slice(i, i + 400);
    const r = await admin.messaging().sendEach(part.map(s => ({ token: s.get("t"), data: { t: "hd" }, webpush: { headers: { Urgency: "high", TTL: "21600" } } })));
    await Promise.all(r.responses.map((x, j) => !x.success && /registration-token-not-registered|invalid-argument|invalid-registration/.test((x.error && x.error.code) || "") ? part[j].ref.delete() : null));
  }
  return null;
});

// רשימת קניות (kniyot): מחירים מהרשתות ותזכורות – ראו shop.js
Object.assign(exports, require("./shop"));


// the developer disconnects a commander: he is signed out on every device (his sign-ins are revoked)
// and taken out of his unit and role; to come back he signs in and joins again with an invite link
exports.kickMember = functions.https.onRequest(async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return res.status(405).send("method");
  try {
    const tok = String(req.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const me = await admin.auth().verifyIdToken(tok);
    const dev = me.email_verified && me.email && crypto.createHash("sha256").update(me.email.toLowerCase()).digest("hex") === DEV_HASH;
    if (!dev) return res.status(403).json({ error: "not allowed" });
    const id = String((req.body && req.body.uid) || "");
    if (!id || id === me.uid || !/^[A-Za-z0-9_-]{6,128}$/.test(id)) return res.status(400).json({ error: "bad uid" });
    const ref = db.doc("members/" + id), snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "no member" });
    const m = snap.data();
    await ref.update({ kickAt: Date.now(), kickBy: me.uid, unitId: "", token: "", title: "",
      kickedFrom: m.unitId || "", kickedTitle: m.title || "" });
    try { await admin.auth().revokeRefreshTokens(id); } catch (e) { console.warn("revoke", e.message); }
    return res.json({ ok: true });
  } catch (e) { console.error("kickMember", e); return res.status(500).json({ error: "failed" }); }
});
// לקראת האירוסין (erusin): תזכורות וסיכום בוקר – ראו erusin.js
Object.assign(exports, require("./erusin"));


// the developer's app moves a commander's account to the unit of his role (company for מ"פ, his platoon for מ"מ…)
exports.moveMember = functions.https.onRequest(async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return res.status(405).send("method");
  try {
    const tok = String(req.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const me = await admin.auth().verifyIdToken(tok);
    const dev = me.email_verified && me.email && crypto.createHash("sha256").update(me.email.toLowerCase()).digest("hex") === DEV_HASH;
    if (!dev) return res.status(403).json({ error: "not allowed" });
    const id = String((req.body && req.body.uid) || ""), unitId = String((req.body && req.body.unitId) || "");
    if (!/^[A-Za-z0-9_-]{6,128}$/.test(id) || !/^[A-Za-z0-9_-]{1,128}$/.test(unitId)) return res.status(400).json({ error: "bad input" });
    const [m, u, t] = await Promise.all([db.doc("members/" + id).get(), db.doc("units/" + unitId).get(), db.doc("unitTokens/" + unitId).get()]);
    if (!m.exists || !u.exists) return res.status(404).json({ error: "missing" });
    await m.ref.update({ unitId, token: (t.exists && t.data().token) || "", movedFrom: m.data().unitId || "", movedAt: Date.now() });
    return res.json({ ok: true });
  } catch (e) { console.error("moveMember", e); return res.status(500).json({ error: "failed" }); }
});
// חתונה: חיבור ל-Muse ולסוכנים אחרים (MCP) – ראו erusin_mcp.js
Object.assign(exports, require("./erusin_mcp"));


// a מ"מ's read-only picture of his company: counts per platoon, no names
exports.coSnapshot = functions.https.onRequest(async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return res.status(405).send("method");
  try {
    const tok = String(req.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const me = await admin.auth().verifyIdToken(tok);
    const mem = await db.doc("members/" + me.uid).get();
    if (!mem.exists) return res.status(403).json({ error: "not a member" });
    const m = mem.data(), title = String(m.title || "").trim();
    const dev = me.email_verified && me.email && crypto.createHash("sha256").update(me.email.toLowerCase()).digest("hex") === DEV_HASH;
    if (!dev && !/^מ["״'׳]?מ$/.test(title)) return res.status(403).json({ error: "role" });
    const us = m.unitId ? await db.doc("units/" + m.unitId).get() : null;
    if (!us || !us.exists) return res.status(403).json({ error: "no unit" });
    const P = us.data().path || {};
    if (!P.b || !P.g || !P.p) return res.status(400).json({ error: "no company" });
    const eq = q => q.where("unit.b", "==", P.b).where("unit.g", "==", P.g).where("unit.p", "==", P.p);
    const now = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Jerusalem" }), T = now.slice(0, 10);
    const [uSnap, sSnap, eSnap, rSnap] = await Promise.all([
      db.collection("units").where("path.b", "==", P.b).where("path.g", "==", P.g).where("path.p", "==", P.p).get(),
      eq(db.collection("soldiers")).get(),
      eq(db.collection("events")).where("kind", "in", ["abs", "med", "wear", "task"]).get(),
      eq(db.collection("requests")).where("status", "in", ["pending", "approved"]).get()]);
    const plts = uSnap.docs.map(d => ({ id: d.id, ...d.data() })).filter(u => u.depth === 4 && u.path && u.path.m);
    const out = new Set();
    eSnap.docs.forEach(d => { const x = d.data();
      if (x.kind === "abs" && x.date && x.date <= T && (x.to || x.date) >= T) out.add(x.soldierId);
      if (x.kind === "med" && x.status === "approved" && x.from && x.from <= T && (x.to || x.from) >= T) out.add(x.soldierId); });
    rSnap.docs.forEach(d => { const r = d.data(); if (r.status === "approved" && r.from && r.from <= T && (r.to || r.from) >= T) out.add(r.soldierId); });
    const S = sSnap.docs.map(d => ({ id: d.id, unit: d.data().unit || {} })), E = eSnap.docs.map(d => d.data()), R = rSnap.docs.map(d => d.data());
    const one = mm => { const inU = x => !mm || (x.unit && x.unit.m === mm); const s = S.filter(inU), o = s.filter(x => out.has(x.id)).length;
      const tk = E.filter(x => x.kind === "task" && !x.done && inU(x));
      return { n: s.length, out: o, in: s.length - o, rq: R.filter(r => r.status === "pending" && inU(r)).length,
        wr: E.filter(x => x.kind === "wear" && x.status !== "done" && inU(x)).length, tk: tk.length, tl: tk.filter(x => x.due && x.due < T).length }; };
    const rows = plts.sort((a, b) => String(a.path.m).localeCompare(String(b.path.m), "he", { numeric: true }))
      .map(u => Object.assign({ name: /מחלק/.test(u.path.m) ? u.path.m : "מחלקה " + u.path.m, mine: u.id === m.unitId }, one(u.path.m)));
    return res.json({ all: one(null), rows });
  } catch (e) { console.error("coSnapshot", e); return res.status(500).json({ error: "failed" }); }
});
