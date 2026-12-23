/* חתונה (erusin): חיבור לסוכני בינה מלאכותית (Muse של Meta, או כל לקוח MCP אחר).
   erusinMcp: שרת MCP פשוט מעל HTTP. מזדהים עם מפתח שיוצרים באפליקציה (הגדרות ושיתוף, "חיבור ל-Muse"),
   בכותרת Authorization: Bearer <מפתח>. המפתח פותח רשימה אחת בלבד, ואפשר לבטל אותו מהאפליקציה בכל רגע. */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const crypto = require("crypto");
if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();

const TZ = "Asia/Jerusalem";
const P = { me: "יעקב", wife: "חושן", herParents: "ההורים של חושן", myParents: "ההורים של יעקב" };
const K = { task: "משימה", request: "בקשה", reminder: "תזכורת" };
const PRI = { 1: "דחוף", 2: "רגיל", 3: "יכול לחכות" };
const ST = { todo: "לא התחיל", doing: "בתהליך", waiting: "ממתין לתשובה", decide: "להחליט יחד", done: "בוצע" };
const stOf = i => i.done ? "done" : ST[i.st] ? i.st : "todo";
const SEC = { venue: "אולם ותאריך", photo: "צלם", dress: "שמלה, איפור ושיער", music: "להקה ומוזיקה", chuppah: "חופה וקידושין", rabbanut: "רבנות", shop: "קניות", invite: "הזמנות ומיתוג", clothes: "ביגוד ואביזרים", health: "בדיקה לפני החתונה", home: "הבית החדש", roles: "תפקידים וספקים", day: "יום החתונה", pics: "צילומים", mikveh: "מקווה", car: "רכב", after: "אחרי החתונה", sheva: "שבע ברכות", shabbat: "שבת חתן", other: "שונות" };

const ilDay = (d = new Date()) => { const p = {}; for (const { type, value } of new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d)) p[type] = value; return `${p.year}-${p.month}-${p.day}`; };
const addDays = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// a local Israel date and time, as a moment in time
const ilTime = (day, hm) => { const guess = Date.parse(`${day}T${hm}:00Z`); const p = {}; for (const { type, value } of new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess))) p[type] = value; const shown = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`); return guess - (shown - guess); };
const remAtOf = i => { if (i.done || !i.due) return null; const t = i.time || (i.kind === "reminder" ? "09:00" : null); return t ? ilTime(i.due, t) : null; };
const ppl = i => (Array.isArray(i.people) && i.people.length ? i.people : [i.person || "me"]).filter(k => P[k]);
const okDay = s => typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s);
const okTime = s => typeof s === "string" && /^\d\d:\d\d$/.test(s);
const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

function view(i) {
  const o = { id: i.id, title: i.title, status: stOf(i), status_he: ST[stOf(i)], kind: K[i.kind] || K.task, people: ppl(i).map(k => P[k]), section: SEC[i.section] || SEC.other, urgency: PRI[i.pri] || PRI[2], done: !!i.done };
  if (i.wait && stOf(i) === "waiting") o.waiting_for = i.wait;
  if (Array.isArray(i.notes) && i.notes.length) o.notes = i.notes.slice(-5).map(n => ({ text: n.t, at: new Date(n.at).toISOString().slice(0, 16) }));
  if (i.due) o.due = i.due; if (i.time) o.time = i.time;
  if (i.ans && Object.keys(i.ans).length) o.details = i.ans;
  if (Array.isArray(i.opts) && i.opts.length) o.options = i.opts.map(x => ({ name: x.name, phone: x.phone, price: x.price, note: x.note, chosen: !!x.chosen }));
  return o;
}

const CHANGE_PROPS = { id: { type: "string" }, status: { type: "string", enum: Object.keys(ST), description: "todo לא התחיל, doing בתהליך, waiting ממתין לתשובה, decide להחליט יחד, done בוצע" },
  waiting_for: { type: "string", description: "ממה מחכים, למשל: הצעת מחיר מאביתר" }, done: { type: "boolean" }, title: { type: "string" },
  due: { type: ["string", "null"] }, time: { type: ["string", "null"] }, people: { type: "array", items: { type: "string", enum: Object.keys(P) } }, urgency: { type: "integer", enum: [1, 2, 3] } };
const TOOLS = [
  { name: "list_tasks", description: "רשימת המשימות בהכנות לחתונה של יעקב וחושן. אפשר לסנן לפי טווח זמן, אדם, נושא או מילת חיפוש. Lists the couple's wedding-planning tasks (Hebrew).",
    inputSchema: { type: "object", properties: {
      range: { type: "string", enum: ["today", "tomorrow", "week", "late", "all"], description: "today = היום והאיחורים, tomorrow = מחר, week = 7 הימים הקרובים, late = באיחור, all = הכל (ברירת מחדל)" },
      person: { type: "string", enum: Object.keys(P), description: "me = יעקב, wife = חושן, herParents = ההורים של חושן, myParents = ההורים של יעקב" },
      query: { type: "string", description: "מילת חיפוש בכותרת" },
      include_done: { type: "boolean", description: "לכלול גם משימות שבוצעו (ברירת מחדל: לא)" } } } },
  { name: "add_task", description: "הוספת משימה, בקשה או תזכורת לרשימה המשותפת. Adds a task to the shared wedding list.",
    inputSchema: { type: "object", required: ["title"], properties: {
      title: { type: "string", description: "מה צריך, בעברית, קצר" },
      people: { type: "array", items: { type: "string", enum: Object.keys(P) }, description: "של מי (אפשר כמה). me = יעקב, wife = חושן" },
      kind: { type: "string", enum: Object.keys(K), description: "task = משימה, request = בקשה, reminder = תזכורת" },
      due: { type: "string", description: "תאריך YYYY-MM-DD" }, time: { type: "string", description: "שעה HH:MM, שעון ישראל. עם תאריך ושעה נשלחת התראה לטלפונים" },
      section: { type: "string", enum: Object.keys(SEC), description: "נושא מהמחברת" },
      urgency: { type: "integer", enum: [1, 2, 3], description: "1 דחוף, 2 רגיל, 3 יכול לחכות" } } } },
  { name: "update_task", description: "עדכון משימה קיימת: סטטוס (לא התחיל, בתהליך, ממתין לתשובה, להחליט יחד, בוצע), ממה מחכים, תאריך, שעה, כותרת, אנשים, דחיפות. Updates a task by id (from list_tasks). Keep the title short: history goes in add_note.",
    inputSchema: { type: "object", required: ["id"], properties: CHANGE_PROPS } },
  { name: "update_tasks", description: "כמה עדכונים בקריאה אחת, עם תוצאה לכל משימה. Several task updates in one call; returns a result per task.",
    inputSchema: { type: "object", required: ["changes"], properties: { changes: { type: "array", maxItems: 50, items: { type: "object", required: ["id"], properties: CHANGE_PROPS } } } } },
  { name: "add_note", description: "הוספת הערה להיסטוריה של משימה, למשל 'נשלח מייל לאביתר'. לא משנה את הכותרת. Adds a dated note to a task's history.",
    inputSchema: { type: "object", required: ["id", "note"], properties: { id: { type: "string" }, note: { type: "string" } } } },
  { name: "get_summary", description: "סיכום אחד: ימים לחתונה, באיחור, היום, דחופות, ממתינות לתשובה, להחליט יחד, הבאות בתור והתקדמות. One-call summary for a quick answer.",
    inputSchema: { type: "object", properties: {} } },
  { name: "suggest_improvement", description: "רישום רעיון לשיפור אפליקציית החתונה עצמה (יכולת חדשה, משהו שחסר או לא נוח). הרעיון מופיע לבני הזוג באפליקציה, והם מחליטים אם להעביר אותו לפיתוח. Saves an idea for improving the wedding app itself; the couple reviews it.",
    inputSchema: { type: "object", required: ["idea"], properties: {
      idea: { type: "string", description: "הרעיון, בעברית, משפט או שניים: מה כדאי להוסיף או לשנות באפליקציה" },
      why: { type: "string", description: "למה זה יעזור (לא חובה)" } } } },
  { name: "get_wedding_details", description: "פרטי החתונה שמולאו: תאריך, ספקים ואנשי קשר (רב, אולם, צלם...), מחירים וטבלאות השוואה. Wedding date, vendors, contacts, prices and comparisons.",
    inputSchema: { type: "object", properties: {} } }
];

// one change to one task (used by update_task and update_tasks)
async function change(bref, a) {
  const ref = bref.collection("items").doc(String(a.id || "")); const snap = await ref.get();
  if (!snap.exists) throw new Error("no task with id " + a.id + ". Use list_tasks to get ids");
  const cur = snap.data(), p = {};
  if (typeof a.title === "string" && clean(a.title, 300)) p.title = clean(a.title, 300);
  if (a.due === null || okDay(a.due)) { p.due = a.due; p.dueAuto = false; }
  if (a.time === null || okTime(a.time)) p.time = a.time;
  if (Array.isArray(a.people)) { const pp = [...new Set(a.people.filter(k => P[k]))]; if (pp.length) { p.people = pp; p.person = pp[0]; } }
  if ([1, 2, 3].includes(a.urgency)) p.pri = a.urgency;
  if (typeof a.done === "boolean") { p.done = a.done; p.doneAt = a.done ? Date.now() : null; }
  if (ST[a.status]) { if (a.status === "done") { p.done = true; p.doneAt = Date.now(); } else { p.st = a.status; if (cur.done) { p.done = false; p.doneAt = null; } } }
  if (typeof a.waiting_for === "string") { p.wait = clean(a.waiting_for, 200) || null; if (p.wait && !p.done) { p.st = "waiting"; } }
  const n = { ...cur, ...p }; p.remAt = remAtOf(n); if (p.remAt !== cur.remAt) p.remSent = false;
  await ref.update(p);
  if (p.remAt) await db.runTransaction(async t => { const b = (await t.get(bref)).data() || {}; if (!b.remNext || p.remAt < b.remNext) t.update(bref, { remNext: p.remAt }); });
  return view({ id: ref.id, ...n, ...p });
}
async function call(name, a, bref, by) {
  const today = ilDay();
  const items = async () => (await bref.collection("items").get()).docs.map(d => ({ id: d.id, ...d.data() }));
  if (name === "list_tasks") {
    let L = await items();
    if (!a.include_done) L = L.filter(i => !i.done);
    if (a.person && P[a.person]) L = L.filter(i => ppl(i).includes(a.person));
    if (a.query) { const q = String(a.query); L = L.filter(i => (i.title || "").includes(q)); }
    const r = a.range || "all", w = addDays(today, 7), t1 = addDays(today, 1);
    if (r === "today") L = L.filter(i => i.due && i.due <= today);
    else if (r === "tomorrow") L = L.filter(i => i.due === t1);
    else if (r === "week") L = L.filter(i => i.due && i.due <= w);
    else if (r === "late") L = L.filter(i => i.due && i.due < today);
    L.sort((x, y) => (x.due || "9") < (y.due || "9") ? -1 : (x.due || "9") > (y.due || "9") ? 1 : (x.pri || 2) - (y.pri || 2));
    return { today, count: L.length, tasks: L.slice(0, 150).map(view) };
  }
  if (name === "add_task") {
    const title = clean(a.title, 300); if (!title) throw new Error("title is required");
    const people = Array.isArray(a.people) ? [...new Set(a.people.filter(k => P[k]))] : []; if (!people.length) people.push("me");
    const i = { title, kind: K[a.kind] ? a.kind : "task", people, person: people[0], event: "wedding", section: SEC[a.section] ? a.section : "other", pri: [1, 2, 3].includes(a.urgency) ? a.urgency : 2,
      due: okDay(a.due) ? a.due : null, time: okTime(a.time) ? a.time : null, done: false, at: Date.now(), by, via: "agent", raw: title };
    i.remAt = remAtOf(i); i.remSent = false;
    const ref = await bref.collection("items").add(i);
    if (i.remAt) await db.runTransaction(async t => { const b = (await t.get(bref)).data() || {}; if (!b.remNext || i.remAt < b.remNext) t.update(bref, { remNext: i.remAt }); });
    return { added: view({ id: ref.id, ...i }) };
  }
  if (name === "update_task") return { updated: await change(bref, a) };
  if (name === "update_tasks") {
    const ch = Array.isArray(a.changes) ? a.changes.slice(0, 50) : [], results = [];
    for (const c of ch) { try { results.push({ id: c.id, ok: true, task: await change(bref, c) }); } catch (e) { results.push({ id: c.id, ok: false, error: String(e.message || e) }); } }
    return { results };
  }
  if (name === "add_note") {
    const ref = bref.collection("items").doc(String(a.id || "")); const snap = await ref.get();
    if (!snap.exists) throw new Error("no task with id " + a.id);
    const t = clean(a.note, 600); if (!t) throw new Error("note is required");
    const notes = [...(Array.isArray(snap.data().notes) ? snap.data().notes : []), { t, by: "agent", at: Date.now() }].slice(-60);
    await ref.update({ notes });
    return { added: true, notes: notes.length };
  }
  if (name === "get_summary") {
    const b = (await bref.get()).data() || {}, L = await items(), open = L.filter(i => !i.done), w = addDays(today, 7);
    const pick = (f, n = 15) => open.filter(f).slice(0, n).map(view);
    const byDue = (x, y) => (x.due || "9") < (y.due || "9") ? -1 : 1;
    open.sort(byDue);
    return { today, wedding_date: b.wedding || null, days_left: b.wedding ? Math.round((Date.parse(b.wedding) - Date.parse(today)) / 864e5) : null,
      late: pick(i => i.due && i.due < today), due_today: pick(i => i.due === today), urgent: pick(i => i.pri === 1),
      waiting_for_answer: pick(i => stOf(i) === "waiting"), decide_together: pick(i => stOf(i) === "decide"), in_progress: pick(i => stOf(i) === "doing"),
      next_7_days: pick(i => i.due && i.due > today && i.due <= w, 10), progress: { done: L.length - open.length, total: L.length } };
  }
  if (name === "suggest_improvement") {
    const idea = clean(a.idea, 600); if (!idea) throw new Error("idea is required");
    const open = (await bref.collection("ideas").get()).docs.filter(d => d.data().status !== "done").length;
    if (open >= 50) throw new Error("יש כבר 50 רעיונות פתוחים. בני הזוג צריכים לעבור עליהם קודם");
    const ref = await bref.collection("ideas").add({ text: idea, why: clean(a.why, 400) || null, at: Date.now(), by, from: "Muse", status: "new" });
    return { saved: true, id: ref.id, note: "הרעיון נשמר באפליקציה, בהגדרות תחת 'רעיונות לשיפור'. בני הזוג יחליטו אם להעביר אותו לפיתוח." };
  }
  if (name === "get_wedding_details") {
    const b = (await bref.get()).data() || {}, L = await items();
    const filled = L.filter(i => (i.ans && Object.keys(i.ans).length) || (Array.isArray(i.opts) && i.opts.length)).map(view);
    const total = L.reduce((s, i) => s + (i.ans && typeof i.ans.price === "number" ? i.ans.price : 0), 0);
    return { wedding_date: b.wedding || null, days_left: b.wedding ? Math.round((Date.parse(b.wedding) - Date.parse(today)) / 864e5) : null, total_expenses_filled: total, details: filled,
      progress: { done: L.filter(i => i.done).length, total: L.length } };
  }
  throw new Error("unknown tool " + name);
}

const rpc = (id, result) => ({ jsonrpc: "2.0", id, result });
const rpcErr = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });

exports.erusinMcp = functions.https.onRequest(async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version");
  res.set("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return res.status(405).set("Allow", "POST").json(rpcErr(null, -32000, "Use POST (MCP streamable HTTP)"));
  // the key opens one list
  const m = /^Bearer\s+(wed_[A-Za-z0-9]{20,80})$/.exec(req.get("Authorization") || "");
  if (!m) return res.status(401).set("WWW-Authenticate", "Bearer").json(rpcErr(null, -32001, "Missing or bad key. Create one in the app: הגדרות ושיתוף > חיבור ל-Muse"));
  const kref = db.doc("erusinKeys/" + crypto.createHash("sha256").update(m[1]).digest("hex"));
  const k = await kref.get();
  if (!k.exists) return res.status(401).set("WWW-Authenticate", "Bearer").json(rpcErr(null, -32001, "This key was cancelled or never existed"));
  const { board, uid } = k.data(), bref = db.doc("erusinBoards/" + board), b = await bref.get();
  if (!b.exists || !(b.data().members || []).includes(uid)) return res.status(403).json(rpcErr(null, -32001, "The list of this key is not available"));
  kref.update({ used: Date.now() }).catch(() => null);

  const one = async msg => {
    const { id, method, params } = msg || {};
    if (id === undefined || id === null) return null; // a notification needs no answer
    try {
      if (method === "initialize") return rpc(id, { protocolVersion: (params && params.protocolVersion) || "2025-06-18", capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "chatuna-wedding", version: "1.0.0" },
        instructions: "ניהול ההכנות לחתונה של יעקב וחושן (בעברית). לתמונת מצב מהירה: get_summary. להוספה: add_task. לעדכון סטטוס או סימון כבוצע: קודם list_tasks לקבלת id ואז update_task, או update_tasks לכמה בבת אחת. מה שקרה (שיחה, מייל) נרשם ב-add_note ולא בכותרת. רעיון לשיפור האפליקציה עצמה: suggest_improvement. me = יעקב, wife = חושן. תאריכים ושעות בשעון ישראל." });
      if (method === "ping") return rpc(id, {});
      if (method === "tools/list") return rpc(id, { tools: TOOLS });
      if (method === "tools/call") {
        const out = await call(params && params.name, (params && params.arguments) || {}, bref, uid);
        return rpc(id, { content: [{ type: "text", text: JSON.stringify(out, null, 1) }], structuredContent: out, isError: false });
      }
      if (method === "resources/list") return rpc(id, { resources: [] });
      if (method === "prompts/list") return rpc(id, { prompts: [] });
      return rpcErr(id, -32601, "Method not found: " + method);
    } catch (e) {
      if (method === "tools/call") return rpc(id, { content: [{ type: "text", text: "שגיאה: " + (e.message || e) }], isError: true });
      return rpcErr(id, -32603, String(e.message || e));
    }
  };
  const body = req.body;
  if (Array.isArray(body)) { const out = (await Promise.all(body.map(one))).filter(Boolean); return out.length ? res.json(out) : res.status(202).send(""); }
  const out = await one(body);
  return out ? res.json(out) : res.status(202).send("");
});
