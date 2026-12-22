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
    if (!dueRem && !dueMorning) continue;
    const items = (await B.ref.collection("items").get()).docs.map(d => ({ ref: d.ref, ...d.data() }));
    const toks = await tokensOf((b.members || []).slice(0, 20));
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
      if (!open.length) continue;
      const late = open.filter(i => i.due && i.due < il.day), today = open.filter(i => i.due === il.day);
      const soon = open.filter(i => i.due && i.due > il.day).sort((x, y) => (x.due < y.due ? -1 : 1));
      const top = [...late, ...today].slice(0, 4).map(i => "• " + i.title + (i.time ? " " + i.time : "") + " · " + names(i));
      const head = today.length || late.length
        ? [today.length ? `היום ${today.length}` : "", late.length ? `באיחור ${late.length}` : ""].filter(Boolean).join(" · ")
        : "היום פנוי" + (soon.length ? ". הבא: " + soon[0].title : "");
      await push(toks, "בוקר טוב. מה יש היום", [head, ...top].join("\n"), "morning");
    }
  }
});
