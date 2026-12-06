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
      data: { title: String(title), body: String(body || "").slice(0, 300), hash: hash || "", tag: kind },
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
  await send("rq", 'בקש"צ חדש ממתין לאישור', join(await nameOf(d), range(d), d.reason), "reqs", d.unit, d.addedBy, { maxDepth: 4 });
});
// approved / rejected → the one who submitted it
exports.pushRequestDecided = functions.firestore.document("requests/{id}").onUpdate(async ch => {
  const a = ch.before.data(), d = ch.after.data();
  if (a.status === d.status || d.status === "pending" || !d.addedBy || d.addedBy === "link" || d.addedBy === d.decidedBy) return;
  await send("mine", d.status === "approved" ? '✅ הבקש"צ אושר' : '❌ הבקש"צ נדחה', join(await nameOf(d), range(d)), "reqs", d.unit, null, { onlyUid: d.addedBy });
});

exports.pushEventNew = functions.firestore.document("events/{id}").onCreate(async snap => {
  const d = snap.data();
  if (d.kind === "med" && d.status === "pending") return send("md", "פנייה רפואית חדשה", join(await nameOf(d), d.reason || d.title), "med", d.unit, d.addedBy, { maxDepth: 4 });
  if (d.kind === "task" && d.pri === 1) return send("tk", "משימה דחופה חדשה", join(d.title, d.who ? "באחריות " + d.who : ""), "tasks", d.unit, d.addedBy);
  if (d.kind === "wear") return send("wr", "דיווח בלאי חדש", join(await nameOf(d), d.item) + (d.via === "link" ? " (מהקישור)" : ""), "wear", d.unit, d.addedBy);
});

const newFaults = (a, d, uid) => { const was = new Set((a.faults || []).map(f => f.id)); return (d.faults || []).filter(f => !f.fixed && !was.has(f.id)); };
const VK = { nmr: 'נמ"ר', tank: "טנק", veh: "רכב" };
exports.pushVehicleFault = functions.firestore.document("events/{id}").onUpdate(async ch => {
  const a = ch.before.data(), d = ch.after.data();
  if (!VK[d.kind]) return;
  const nw = newFaults(a, d);
  if (!nw.length) return;
  await send("vf", 'תקלה חדשה בכלי (נמ"ר, טנק, רכב)', VK[d.kind] + " " + (d.num || "") + ": " + nw.map(f => f.desc).join(" · "), "", d.unit, nw[0].by);
});
exports.pushWeaponFault = functions.firestore.document("weapons/{id}").onUpdate(async ch => {
  const a = ch.before.data(), d = ch.after.data();
  const nw = newFaults(a, d);
  if (!nw.length) return;
  await send("wp", 'תקלה חדשה באמל"ח', join(d.type, d.num) + ": " + nw.map(f => f.desc).join(" · "), "weapons", d.unit, nw[0].by);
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
  await send("ck", p ? "✓ כולם " + p : "✓ " + (d.title || "הסימון") + ": כולם סומנו", (d.ids || []).length + " מתוך " + (d.ids || []).length + " סומנו", "", d.unit, d.lastBy || null);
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
