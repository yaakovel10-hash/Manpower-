/* לקראת האירוסין (erusin): התראות לטלפונים של בני הזוג.
   erusinTick: כל 5 דקות. שולח תזכורת לכל פריט שהגיע הזמן שלו (תאריך ושעה), וסיכום בוקר פעם ביום בשעה שנבחרה. */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();

const P = { me: "יעקב", wife: "חושן", herParents: "ההורים של חושן", myParents: "ההורים של יעקב" };
const TZ = "Asia/Jerusalem";
const ilNow = () => {
  const p = {}; for (const { type, value } of new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date())) p[type] = value;
  return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
};
const names = i => (Array.isArray(i.people) && i.people.length ? i.people : [i.person]).map(k => P[k] || P.me).join(", ");
const minOf = t => { const m = /^(\d\d):(\d\d)$/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : 7 * 60 + 45; };

async function tokensOf(members) {
  const toks = [];
  for (let i = 0; i < members.length; i += 30) {
    const s = await db.collection("erusinPush").where("uid", "in", members.slice(i, i + 30)).get();
    s.forEach(d => { if (d.data().token) toks.push({ ref: d.ref, token: d.data().token }); });
  }
  return toks;
}
async function push(toks, title, body, tag) {
  if (!toks.length) return;
  const res = await admin.messaging().sendEach(toks.map(t => ({ token: t.token, data: { title, body, tag }, webpush: { headers: { Urgency: "high", TTL: "43200" } } })));
  await Promise.all(res.responses.map((r, j) => (!r.success && r.error && /not-registered|invalid-registration-token|invalid-argument/.test(r.error.code || "")) ? toks[j].ref.delete().catch(() => null) : null));
}

// the same test as the app: every person on the task is Yaakov ("me") or Hoshen ("wife"); no person counts as Yaakov's
const PK = ["me", "wife", "myParents", "herParents"];
function privOf(i) { const p = Array.isArray(i.people) && i.people.filter(k => PK.includes(k)).length ? i.people.filter(k => PK.includes(k)) : [PK.includes(i.person) ? i.person : "me"]; return p.every(k => k === "me" || k === "wife"); }
exports._privOf = privOf;
exports.erusinTick = functions.pubsub.schedule("every 5 minutes").timeZone(TZ).onRun(async () => {
  const now = Date.now(), il = ilNow();
  const boards = await db.collection("erusinBoards").get();
  for (const B of boards.docs) {
    const b = B.data(), mo = b.morning || { on: true, at: "07:45" };
    const dueRem = b.remNext && b.remNext <= now;
    const at = minOf(mo.at), dueMorning = mo.on !== false && b.lastMorning !== il.day && il.min >= at && il.min < at + 180;
    const duePay = b.lastPay !== il.day && il.min >= at && il.min < at + 180; // payment reminders come even with the morning summary off
    const smart = b.smart !== false, duePing = smart && b.ping && b.ping > (b.pingDone || 0);
    if (!dueRem && !dueMorning && !duePay && !duePing) continue;
    const items = (await B.ref.collection("items").get()).docs.map(d => ({ ref: d.ref, ...d.data() }));
    const toks = await tokensOf((b.members || []).slice(0, 20));
    // a task only for Yaakov and Hoshen goes only to their phones, never to anyone else on the list
    const wife = b.wife || (b.members || []).find(u => u !== b.owner), couple = [b.owner, wife].filter(Boolean);
    const tokC = await tokensOf(couple), isPriv = i => privOf(i), toFor = i => (isPriv(i) ? tokC : toks);
    const guests = (b.members || []).filter(u => !couple.includes(u)).slice(0, 20);
    if (duePing) {
      // something became urgent: tell the others right away
      await B.ref.update({ pingDone: b.ping });
      for (const i of items) {
        if (i.done || i.pri !== 1 || i.urgentTold !== false) continue;
        const others = await tokensOf((isPriv(i) ? couple : b.members || []).filter(u => u !== i.urgBy).slice(0, 20));
        await push(others.length ? others : toFor(i), "נהיה דחוף", (i.title || "") + " · " + names(i), "u-" + i.ref.id);
        await i.ref.update({ urgentTold: true });
      }
    }
    if (dueRem) {
      for (const i of items) {
        if (i.done || i.remSent || !i.remAt || i.remAt > now) continue;
        if (i.remAt > now - 36e5 * 24) await push(toFor(i), i.kind === "reminder" ? "תזכורת" : "הגיע הזמן", (i.title || "") + " · " + names(i), "i-" + i.ref.id);
        await i.ref.update({ remSent: true });
        i.remSent = true;
      }
      const next = items.filter(i => !i.done && !i.remSent && i.remAt).map(i => i.remAt);
      await B.ref.update({ remNext: next.length ? Math.min(...next) : null });
    }
    if (dueMorning) {
      await B.ref.update({ lastMorning: il.day });
      const summary = async (open, to) => {
      const late = open.filter(i => i.due && i.due < il.day), today = open.filter(i => i.due === il.day);
      const soon = open.filter(i => i.due && i.due > il.day).sort((x, y) => (x.due < y.due ? -1 : 1));
      const top = [...late, ...today].slice(0, 4).map(i => "• " + i.title + (i.time ? " " + i.time : "") + " · " + names(i));
      const head = today.length || late.length
        ? [today.length ? `היום ${today.length}` : "", late.length ? `באיחור ${late.length}` : ""].filter(Boolean).join(" · ")
        : "היום פנוי" + (soon.length ? ". הבא: " + soon[0].title : "");
      const waiting = open.filter(i => i.st === "waiting").length;
      const vs0 = (await B.ref.collection("vendors").get()).docs.map(d => d.data());
      const nextPay = vs0.flatMap(v => (Array.isArray(v.payments) ? v.payments : []).filter(p => p && !p.paid && p.due && p.amount).map(p => ({ v, p }))).sort((x, y) => x.p.due < y.p.due ? -1 : 1)[0];
      const extra = [waiting ? `ממתין לתשובה ${waiting}` : "", nextPay ? `התשלום הבא: ₪${Number(nextPay.p.amount).toLocaleString("he-IL")} ל${nextPay.v.name || "ספק"}, ${nextPay.p.due.split("-").reverse().slice(0, 2).join(".")}` : ""].filter(Boolean);
      if (open.length && to.length) await push(to, "בוקר טוב. מה יש היום", [head, ...top, ...extra].join("\n"), "morning");
      };
      await summary(items.filter(i => !i.done), tokC);
      if (guests.length) await summary(items.filter(i => !i.done && !isPriv(i)), await tokensOf(guests));
    }
    if (duePay && smart) {
      for (const i of items) {
        if (i.done || i.st !== "waiting" || !i.waitSince || i.waitTold === i.waitSince) continue;
        const days = Math.floor((now - i.waitSince) / 864e5); if (days < 3) continue;
        await push(toFor(i), `עדיין מחכים · ${days} ימים`, (i.wait || i.title || "") + (i.wait ? " · " + i.title : ""), "w-" + i.ref.id);
        await i.ref.update({ waitTold: i.waitSince });
      }
      for (const d of (await B.ref.collection("vendors").get()).docs) {
        const v = d.data(); if (v.status !== "contacted" || !v.statusAt || v.nudged === v.statusAt) continue;
        const days = Math.floor((now - v.statusAt) / 864e5); if (days < 4) continue;
        await push(toks, `${v.name || "ספק"} לא חזרו אליכם`, `${days} ימים מאז שפניתם. אולי כדאי להתקשר שוב`, "n-" + d.id);
        await d.ref.update({ nudged: v.statusAt });
      }
      // a quote that runs out in three days or less, once per date
      for (const d of (await B.ref.collection("vendors").get()).docs) {
        const v = d.data(); if (!v.validUntil || v.status === "closed" || v.status === "dropped" || v.validTold === v.validUntil) continue;
        const left = Math.round((Date.parse(v.validUntil + "T12:00:00Z") - Date.parse(il.day + "T12:00:00Z")) / 864e5); if (left > 3 || left < 0) continue;
        await push(toks, `ההצעה של ${v.name || "ספק"} פגה ${left === 0 ? "היום" : left === 1 ? "מחר" : `בעוד ${left} ימים`}`, "אם רוצים אותם, זה הזמן לסגור או לבקש הארכה", "v-" + d.id);
        await d.ref.update({ validTold: v.validUntil });
      }
    }
    if (duePay) {
      await B.ref.update({ lastPay: il.day });
      // payments: a reminder the day before, and on the day, for each payment not marked as paid
      const tomorrow = new Date(Date.parse(il.day + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);
      const vs = (await B.ref.collection("vendors").get()).docs;
      for (const d of vs) {
        const v = d.data(); let changed = false;
        const pays = (Array.isArray(v.payments) ? v.payments : []).map(p => {
          if (!p || p.paid || !p.due || !p.amount) return p;
          const when = p.due === tomorrow ? "מחר" : p.due === il.day ? "היום" : null;
          if (!when || p.told === p.due + when) return p;
          changed = true; return Object.assign({}, p, { told: p.due + when, _send: when });
        });
        for (const p of pays) if (p && p._send) await push(toks, `תשלום ${p._send}: ₪${Number(p.amount).toLocaleString("he-IL")}`, (v.name || "") + (p.label ? " · " + p.label : ""), "pay-" + d.id + "-" + p.id);
        if (changed) await d.ref.update({ payments: pays.map(p => { if (p && p._send) { const q = Object.assign({}, p); delete q._send; return q; } return p; }) });
      }
    }
  }
});

/* erusinDay: לו"ז יום החתונה לקריאה בלבד, למי שיש לו את הקישור (צלם, להקה, משפחה). בלי חשבון.
   מציג רק את הלו"ז ואת התאריך: לא משימות, לא אורחים ולא כסף. ביטול הקישור באפליקציה מכבה אותו מיד. */
const escH = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function dayPage(b) {
  const D = (Array.isArray(b.day) ? b.day : []).filter(x => x && typeof x === "object").slice(0, 60).sort((x, y) => String(x.time || "99") < String(y.time || "99") ? -1 : 1);
  const W = /^\d{4}-\d\d-\d\d$/.test(b.wedding || "") ? new Intl.DateTimeFormat("he-IL", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(b.wedding + "T12:00:00Z")) : "";
  const tel = p => String(p || "").replace(/[^\d+]/g, "");
  const rows = D.map(x => `<li><span class="t">${escH(String(x.time || "").slice(0, 5))}</span><span class="d" aria-hidden="true"></span><span class="b"><b>${escH(String(x.what || "").slice(0, 120))}${x.for === "me" ? ' <em class="f">החתן</em>' : x.for === "wife" ? ' <em class="f">הכלה</em>' : ""}</b>${x.place ? `<span>${escH(String(x.place).slice(0, 80))}</span>` : ""}${x.who ? `<span>${escH(String(x.who).slice(0, 60))}${tel(x.phone).length >= 9 ? ` · <a href="tel:${escH(tel(x.phone))}">${escH(String(x.phone).slice(0, 30))}</a>` : ""}</span>` : ""}</span></li>`).join("");
  return `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="300"><title>לו"ז החתונה</title>
<style>:root{color-scheme:light dark;--bg:#F6F2E9;--sf:#FDFBF6;--soft:#E3DCCD;--ink:#2F261F;--mut:#76665A;--acc:#6E5A4A}@media(prefers-color-scheme:dark){:root{--bg:#1C1814;--sf:#26201B;--soft:#3A3129;--ink:#F4EEE3;--mut:#BCAE9F;--acc:#D4C8B8}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}main{max-width:560px;margin:0 auto;padding:28px 20px 40px}
h1{font-size:28px;margin:0}p.w{margin:4px 0 22px;color:var(--mut)}ul{list-style:none;margin:0;padding:0}li{display:grid;grid-template-columns:52px 22px 1fr;min-height:52px}
.t{font-weight:600;padding-top:10px;font-variant-numeric:tabular-nums}.d{position:relative}.d::before{content:"";position:absolute;top:0;bottom:0;right:10px;width:2px;background:var(--soft)}
.d::after{content:"";position:absolute;top:15px;right:5px;width:12px;height:12px;border-radius:50%;background:var(--acc);box-shadow:0 0 0 3px var(--bg)}li:first-child .d::before{top:15px}li:last-child .d::before{bottom:auto;height:15px}
.b{display:flex;flex-direction:column;gap:2px;padding:9px 0 12px}.f{font-style:normal;font-weight:400;font-size:12px;color:var(--mut);border:1px solid var(--soft);border-radius:99px;padding:0 8px;margin-inline-start:4px}.b span{font-size:14px;color:var(--mut)}a{color:inherit}.e{color:var(--mut)}</style></head>
<body><main><h1>לו"ז החתונה</h1><p class="w">${escH(W)}</p>${rows ? `<ul>${rows}</ul>` : `<p class="e">עוד לא נקבע לו"ז.</p>`}</main></body></html>`;
}
exports.erusinDay = functions.https.onRequest(async (req, res) => {
  res.set("X-Content-Type-Options", "nosniff"); res.set("Referrer-Policy", "no-referrer"); res.set("X-Frame-Options", "DENY");
  res.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
  if (req.method !== "GET") return res.status(405).send("");
  const t = String(req.query.t || "");
  const notFound = () => res.status(404).type("html").send(`<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>לו"ז החתונה</title></head><body style="font:16px system-ui;padding:28px;background:#F6F2E9;color:#2F261F">הקישור הזה לא פעיל. אפשר לבקש מהזוג קישור חדש.</body></html>`);
  if (!/^[a-z0-9]{16,40}$/i.test(t)) return notFound();
  const s = await db.collection("erusinBoards").where("dayTok", "==", t).limit(1).get();
  if (s.empty) return notFound();
  res.set("Cache-Control", "private, max-age=60");
  res.type("html").send(dayPage(s.docs[0].data()));
});
exports._dayPage = dayPage;
