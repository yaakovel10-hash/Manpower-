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
    if (duePing) {
      // something became urgent: tell the others right away
      await B.ref.update({ pingDone: b.ping });
      for (const i of items) {
        if (i.done || i.pri !== 1 || i.urgentTold !== false) continue;
        const others = await tokensOf((b.members || []).filter(u => u !== i.urgBy).slice(0, 20));
        await push(others.length ? others : toks, "נהיה דחוף", (i.title || "") + " · " + names(i), "u-" + i.ref.id);
        await i.ref.update({ urgentTold: true });
      }
    }
    if (dueRem) {
      for (const i of items) {
        if (i.done || i.remSent || !i.remAt || i.remAt > now) continue;
        if (i.remAt > now - 36e5 * 24) await push(toks, i.kind === "reminder" ? "תזכורת" : "הגיע הזמן", (i.title || "") + " · " + names(i), "i-" + i.ref.id);
        await i.ref.update({ remSent: true });
        i.remSent = true;
      }
      const next = items.filter(i => !i.done && !i.remSent && i.remAt).map(i => i.remAt);
      await B.ref.update({ remNext: next.length ? Math.min(...next) : null });
    }
    if (dueMorning) {
      await B.ref.update({ lastMorning: il.day });
      const open = items.filter(i => !i.done);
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
      if (open.length) await push(toks, "בוקר טוב. מה יש היום", [head, ...top, ...extra].join("\n"), "morning");
    }
    if (duePay && smart) {
      for (const i of items) {
        if (i.done || i.st !== "waiting" || !i.waitSince || i.waitTold === i.waitSince) continue;
        const days = Math.floor((now - i.waitSince) / 864e5); if (days < 3) continue;
        await push(toks, `עדיין מחכים · ${days} ימים`, (i.wait || i.title || "") + (i.wait ? " · " + i.title : ""), "w-" + i.ref.id);
        await i.ref.update({ waitTold: i.waitSince });
      }
      for (const d of (await B.ref.collection("vendors").get()).docs) {
        const v = d.data(); if (v.status !== "contacted" || !v.statusAt || v.nudged === v.statusAt) continue;
        const days = Math.floor((now - v.statusAt) / 864e5); if (days < 4) continue;
        await push(toks, `${v.name || "ספק"} לא חזרו אליכם`, `${days} ימים מאז שפניתם. אולי כדאי להתקשר שוב`, "n-" + d.id);
        await d.ref.update({ nudged: v.statusAt });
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
