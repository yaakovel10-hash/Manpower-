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
const VS = { contacted: "פנינו", quote: "קיבלנו הצעה", met: "נפגשנו", closed: "סגרנו", dropped: "ירד מהפרק" };
const CLOSE_BY_SEC = { venue: "t-v4", photo: "t-p3", music: "t-m2" };
const num = v => typeof v === "number" && isFinite(v) ? v : null;
const rid = () => crypto.randomBytes(4).toString("hex");
const AV = { available: "פנויים בתאריך", booked: "תפוסים בתאריך", checking: "בודקים", unknown: "לא ידוע" };
const normName = t => String(t || "").toLowerCase().replace(/[\u0591-\u05C7"'׳״`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// a section given as its key ("music") or as its Hebrew name ("להקה ומוזיקה", also loosely "להקה"); anything else is an error with the list
function secOf(x) {
  if (x == null || x === "") return null;
  const k = String(x).trim(); if (SEC[k]) return k;
  const n = normName(k); const hit = Object.keys(SEC).find(key => normName(SEC[key]) === n) || Object.keys(SEC).find(key => n.length >= 2 && normName(SEC[key]).split(" ").some(w => w.length >= 2 && (w === n || n.split(" ").includes(w))));
  if (hit) return hit;
  throw new Error(`unknown section "${k}". Valid sections: ` + Object.entries(SEC).map(([key, he]) => `${key} (${he})`).join(", "));
}
const linksOf = L => (Array.isArray(L) ? L : []).slice(0, 20).map(l => ({ label: clean(l && l.label, 60) || "קישור", url: String((l && l.url) || "").trim().slice(0, 500) })).filter(l => /^https:\/\/[^\s<>"]+$/i.test(l.url));
const vview = v => ({ ...vview0(v), contact_name: v.contact || undefined, phone2: v.phone2 || undefined, availability: v.avail || "unknown", availability_he: AV[v.avail] || AV.unknown, availability_note: v.availNote || undefined,
  links: (v.links || []).length ? v.links : undefined, lineup: v.lineup || undefined, sound_included: typeof v.sound === "boolean" ? v.sound : undefined, duration_hours: num(v.hours) != null ? num(v.hours) : undefined,
  price_includes_vat: typeof v.vat === "boolean" ? v.vat : undefined, distance_fee: num(v.distFee) != null ? num(v.distFee) : undefined,
  final_price: num(v.price) != null ? num(v.price) + (num(v.distFee) || 0) : undefined, valid_until: v.validUntil || undefined,
  payments_summary: v.status === "closed" && num(v.price) != null ? (() => { const paid = (v.payments || []).filter(x => x && x.paid).reduce((t, x) => t + (num(x.amount) || 0), 0), fp = num(v.price) + (num(v.distFee) || 0); return { paid, left: Math.max(0, fp - paid) }; })() : undefined });
const vview0 = v => ({ id: v.id, name: v.name, section: SEC[v.section] || SEC.other, status: v.status || "quote", status_he: VS[v.status] || VS.quote, price: num(v.price), phone: v.phone || undefined, email: v.email || undefined, included: v.incl || undefined, note: v.note || undefined,
  payments: (Array.isArray(v.payments) ? v.payments : []).map(p => ({ id: p.id, label: p.label || undefined, amount: num(p.amount), due: p.due || undefined, paid: !!p.paid })) });
async function money(bref, b, L) {
  const V = (await bref.collection("vendors").get()).docs.map(d => ({ id: d.id, ...d.data() }));
  const closed = V.filter(v => v.status === "closed"), secClosed = new Set(closed.map(v => v.section));
  let committed = closed.reduce((s, v) => s + (num(v.price) || 0), 0);
  L.forEach(i => { const p = i.ans && num(i.ans.price); if (p && i.id !== "t-o1" && !secClosed.has(i.section)) committed += p; });
  const pays = V.flatMap(v => (Array.isArray(v.payments) ? v.payments : []).map(p => ({ v, p })));
  const paid = pays.filter(x => x.p.paid).reduce((s, x) => s + (num(x.p.amount) || 0), 0);
  const upcoming = pays.filter(x => !x.p.paid && num(x.p.amount)).sort((x, y) => (x.p.due || "9") < (y.p.due || "9") ? -1 : 1).slice(0, 10).map(x => ({ vendor: x.v.name, vendor_id: x.v.id, payment_id: x.p.id, label: x.p.label, amount: x.p.amount, due: x.p.due || null }));
  const budget = num(b.budget);
  return { V, money: { budget, committed, paid, left_to_pay: committed - paid, left_in_budget: budget != null ? budget - committed : null, upcoming_payments: upcoming } };
}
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
const RSVP = { pending: "לא ענו", yes: "מגיעים", maybe: "אולי", no: "לא מגיעים" };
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
  { name: "list_vendors", description: "רשימת הספקים: סטטוס (פנינו, קיבלנו הצעה, נפגשנו, סגרנו, ירד מהפרק), מחיר, מה כלול, טלפון, מייל ותשלומים. אפשר לסנן לפי נושא. Lists vendors and quotes.",
    inputSchema: { type: "object", properties: { section: { type: "string", description: "מפתח או שם בעברית" } } } },
  { name: "add_vendor_quote", description: "רישום ספק או הצעת מחיר שהגיעה (למשל במייל). אם יש כבר ספק באותו שם (בכל נושא), הוא מתעדכן ולא נוצרת כפילות. section: המפתח או השם בעברית; נושא לא מוכר מחזיר שגיאה עם הרשימה. Records a vendor quote.",
    inputSchema: { type: "object", required: ["name", "section"], properties: {
      name: { type: "string" }, section: { type: "string", description: "מפתח או שם בעברית: " + Object.entries(SEC).map(([k, v]) => k + " " + v).join(", ") }, contact_name: { type: "string", description: "שם איש הקשר" }, phone2: { type: "string", description: "טלפון נוסף" }, main_phone: { type: "number", enum: [1, 2], description: "איזה מספר הראשי, שאליו כדאי לפנות" },
      availability: { type: "string", enum: Object.keys(AV), description: "available פנויים, booked תפוסים, checking בודקים, unknown" }, availability_note: { type: "string" },
      links: { type: "array", items: { type: "object", required: ["url"], properties: { label: { type: "string" }, url: { type: "string", description: "https בלבד" } } }, description: "קטלוג, גלריה, סרטון. מחליף את הרשימה" },
      lineup: { type: "string", description: "הרכב" }, sound_included: { type: "boolean", description: "מגיעים עם הגברה" }, duration_hours: { type: "number" }, price_includes_vat: { type: "boolean" }, distance_fee: { type: "number", description: "תוספת מרחק בשקלים" }, valid_until: { type: "string", description: "ההצעה בתוקף עד, YYYY-MM-DD. שלושה ימים לפני נשלחת תזכורת" }, 
      price: { type: "number", description: "בשקלים" }, included: { type: "string", description: "מה כלול בהצעה" }, phone: { type: "string" }, email: { type: "string" }, note: { type: "string" },
      status: { type: "string", enum: Object.keys(VS), description: "ברירת מחדל: quote (קיבלנו הצעה)" } } } },
  { name: "update_vendor", description: "עדכון ספק: סטטוס, מחיר, מה כלול, טלפונים ואיש קשר, זמינות בתאריך, קישורים, פרטי הצעה, מייל, הערה. סטטוס closed (סגרנו) ממלא גם את משימת הסגירה במחברת. Updates a vendor by id.",
    inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string" }, name: { type: "string" }, section: { type: "string", description: "מפתח או שם בעברית" }, status: { type: "string", enum: Object.keys(VS) }, price: { type: "number" }, included: { type: "string" }, phone: { type: "string" }, email: { type: "string" }, note: { type: "string" },
      contact_name: { type: "string", description: "שם איש הקשר" }, phone2: { type: "string", description: "טלפון נוסף" }, main_phone: { type: "number", enum: [1, 2], description: "איזה מספר הראשי, שאליו כדאי לפנות" },
      availability: { type: "string", enum: Object.keys(AV), description: "available פנויים, booked תפוסים, checking בודקים, unknown" }, availability_note: { type: "string" },
      links: { type: "array", items: { type: "object", required: ["url"], properties: { label: { type: "string" }, url: { type: "string", description: "https בלבד" } } }, description: "קטלוג, גלריה, סרטון. מחליף את הרשימה" },
      lineup: { type: "string", description: "הרכב" }, sound_included: { type: "boolean", description: "מגיעים עם הגברה" }, duration_hours: { type: "number" }, price_includes_vat: { type: "boolean" }, distance_fee: { type: "number", description: "תוספת מרחק בשקלים" },  } } },
  { name: "delete_vendor", description: "מחיקת ספק לפי id (למשל כפילות). Deletes a vendor.", inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string" } } } },
  { name: "merge_vendors", description: "איחוד כפילות: מעביר מ-from_id ל-into_id כל שדה שחסר שם, את התשלומים, הקישורים וההערות, ומוחק את from_id. Merges a duplicate vendor into another.",
    inputSchema: { type: "object", required: ["from_id", "into_id"], properties: { from_id: { type: "string" }, into_id: { type: "string" } } } },
  { name: "record_payment", description: "רישום תשלום לספק: מקדמה או תשלום עתידי עם תאריך, או סימון תשלום קיים כשולם. יום לפני תשלום שלא שולם נשלחת התראה. Adds a payment to a vendor, or marks one as paid.",
    inputSchema: { type: "object", required: ["vendor_id"], properties: { vendor_id: { type: "string" }, payment_id: { type: "string", description: "לסימון תשלום קיים" }, amount: { type: "number" }, due: { type: "string", description: "YYYY-MM-DD" }, label: { type: "string", description: "למשל: מקדמה, יתרה" }, paid: { type: "boolean" }, note: { type: "string", description: "הערה, למשל: ממתין לעדכון מאבא של חושן" } } } },
  { name: "delete_task", description: "מחיקת משימה לפי id (מ-list_tasks). שימו לב: אי אפשר לשחזר. Deletes a task.", inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string" } } } },
  { name: "list_guests", description: "רשימת האורחים וסיכום: כמה הוזמנו, אישרו, לא ענו, לא מגיעים, לפי צד וקבוצה, והתחייבות לאולם. אפשר לסנן לפי סטטוס הגעה או לחפש שם. Lists guests and RSVP counts.",
    inputSchema: { type: "object", properties: { rsvp: { type: "string", enum: Object.keys(RSVP) }, search: { type: "string" } } } },
  { name: "add_guests", description: "הוספת אורחים (עד 200 בבת אחת). כל אורח: שם, כמה איש, טלפון, צד (me צד יעקב, wife צד חושן, both משותף) וקבוצה. Adds guests.",
    inputSchema: { type: "object", required: ["guests"], properties: { guests: { type: "array", maxItems: 200, items: { type: "object", required: ["name"], properties: {
      name: { type: "string" }, count: { type: "number" }, phone: { type: "string" }, side: { type: "string", enum: ["me", "wife", "both"] }, group: { type: "string" }, food: { type: "string", description: "רגישות באוכל" }, shuttle: { type: "boolean" } } } } } } },
  { name: "set_guest_rsvp", description: "עדכון אישור הגעה של אורח לפי id (מ-list_guests): yes מגיעים, no לא מגיעים, maybe אולי, pending לא ענו. אפשר לעדכן גם כמה איש. Sets a guest's RSVP.",
    inputSchema: { type: "object", required: ["id", "rsvp"], properties: { id: { type: "string" }, rsvp: { type: "string", enum: Object.keys(RSVP) }, count: { type: "number" }, food: { type: "string" }, shuttle: { type: "boolean" } } } },
  { name: "get_wedding_details", description: "פרטי החתונה שמולאו: תאריך, ספקים ואנשי קשר (רב, אולם, צלם...), מחירים וטבלאות השוואה. Wedding date, vendors, contacts, prices and comparisons.",
    inputSchema: { type: "object", properties: {} } }
];

const gN = g => Math.max(1, Math.min(50, Math.round(Number(g.count) || 1)));
async function guestStats(bref, b) {
  const G = (await bref.collection("guests").get()).docs.map(d => ({ id: d.id, ...d.data() })), sum = f => G.filter(f).reduce((s, g) => s + gN(g), 0);
  return { G, stats: { invited: sum(() => true), yes: sum(g => g.rsvp === "yes"), maybe: sum(g => g.rsvp === "maybe"), no: sum(g => g.rsvp === "no"), pending: sum(g => !RSVP[g.rsvp] || g.rsvp === "pending"),
    venue_commitment: Number(b.guestCommit) || null, families: G.length, side_jacob: sum(g => g.side === "me"), side_hoshen: sum(g => g.side === "wife"), shared: sum(g => !g.side || g.side === "both") } };
}
const gview = g => ({ id: g.id, name: g.name, count: gN(g), rsvp: RSVP[g.rsvp] ? g.rsvp : "pending", side: g.side || "both", group: g.group || null, phone: g.phone || null, food: g.food || null, shuttle: !!g.shuttle });

// a task only for Yaakov and Hoshen (same test as the app): someone else on the list does not see or change it
const privOf = i => ppl(i).every(k => k === "me" || k === "wife");
const coupleOf = b => [b.owner, b.wife || (b.members || []).find(u => u !== b.owner)].filter(Boolean);
const NOPRIV = "a task only for Yaakov and Hoshen can be added or changed only by them";
// one change to one task (used by update_task and update_tasks)
async function change(bref, a, isC = true) {
  const ref = bref.collection("items").doc(String(a.id || "")); const snap = await ref.get();
  if (!snap.exists || (!isC && privOf(snap.data()))) throw new Error("no task with id " + a.id + ". Use list_tasks to get ids");
  const cur = snap.data(), p = {};
  if (typeof a.title === "string" && clean(a.title, 300)) p.title = clean(a.title, 300);
  if (a.due === null || okDay(a.due)) { p.due = a.due; p.dueAuto = false; }
  if (a.time === null || okTime(a.time)) p.time = a.time;
  if (Array.isArray(a.people)) { const pp = [...new Set(a.people.filter(k => P[k]))]; if (pp.length) { p.people = pp; p.person = pp[0]; p.priv = privOf({ ...cur, ...p }); if (!isC && p.priv) throw new Error(NOPRIV); } }
  if ([1, 2, 3].includes(a.urgency)) { p.pri = a.urgency; if (a.urgency === 1 && cur.pri !== 1) { p.urgentTold = false; p.urgBy = "agent"; } }
  if (typeof a.done === "boolean") { p.done = a.done; p.doneAt = a.done ? Date.now() : null; }
  if (ST[a.status]) { if (a.status === "done") { p.done = true; p.doneAt = Date.now(); } else { p.st = a.status; if (cur.done) { p.done = false; p.doneAt = null; } } }
  if (typeof a.waiting_for === "string") { p.wait = clean(a.waiting_for, 200) || null; if (p.wait && !p.done) { p.st = "waiting"; } }
  if (p.st === "waiting" && stOf(cur) !== "waiting") p.waitSince = Date.now();
  const n = { ...cur, ...p }; p.remAt = remAtOf(n); if (p.remAt !== cur.remAt) p.remSent = false;
  await ref.update(p);
  if (p.urgentTold === false) await bref.update({ ping: Date.now() });
  if (p.remAt) await db.runTransaction(async t => { const b = (await t.get(bref)).data() || {}; if (!b.remNext || p.remAt < b.remNext) t.update(bref, { remNext: p.remAt }); });
  return view({ id: ref.id, ...n, ...p });
}
async function call(name, a, bref, by) {
  const today = ilDay();
  const isC = coupleOf((await bref.get()).data() || {}).includes(by);
  const items = async () => (await bref.collection("items").get()).docs.map(d => ({ id: d.id, ...d.data() })).filter(i => isC || !privOf(i));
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
    const i = { ...(a.urgency === 1 ? { urgentTold: false, urgBy: "agent" } : {}), title, kind: K[a.kind] ? a.kind : "task", people, person: people[0], event: "wedding", section: SEC[a.section] ? a.section : "other", pri: [1, 2, 3].includes(a.urgency) ? a.urgency : 2,
      due: okDay(a.due) ? a.due : null, time: okTime(a.time) ? a.time : null, done: false, at: Date.now(), by, via: "agent", raw: title };
    i.remAt = remAtOf(i); i.remSent = false; i.priv = privOf(i); if (!isC && i.priv) throw new Error(NOPRIV);
    const ref = await bref.collection("items").add(i);
    if (i.urgentTold === false) await bref.update({ ping: Date.now() });
    if (i.remAt) await db.runTransaction(async t => { const b = (await t.get(bref)).data() || {}; if (!b.remNext || i.remAt < b.remNext) t.update(bref, { remNext: i.remAt }); });
    return { added: view({ id: ref.id, ...i }) };
  }
  if (name === "update_task") return { updated: await change(bref, a, isC) };
  if (name === "delete_task") {
    const ref = bref.collection("items").doc(String(a.id || "")); const s0 = await ref.get(); if (!s0.exists || (!isC && privOf(s0.data()))) throw new Error("no task with id " + a.id + ". Use list_tasks");
    const title = s0.data().title; await ref.delete(); return { deleted: a.id, title };
  }
  if (name === "update_tasks") {
    const ch = Array.isArray(a.changes) ? a.changes.slice(0, 50) : [], results = [];
    for (const c of ch) { try { results.push({ id: c.id, ok: true, task: await change(bref, c, isC) }); } catch (e) { results.push({ id: c.id, ok: false, error: String(e.message || e) }); } }
    return { results };
  }
  if (name === "add_note") {
    const ref = bref.collection("items").doc(String(a.id || "")); const snap = await ref.get();
    if (!snap.exists || (!isC && privOf(snap.data()))) throw new Error("no task with id " + a.id);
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
      next_7_days: pick(i => i.due && i.due > today && i.due <= w, 10), progress: { done: L.length - open.length, total: L.length }, money: (await money(bref, b, L)).money, guests: (await guestStats(bref, b)).stats };
  }
  if (name === "list_guests") {
    const b = (await bref.get()).data() || {}, { G, stats } = await guestStats(bref, b), q = clean(a.search, 60);
    let L = G; if (RSVP[a.rsvp]) L = L.filter(g => (RSVP[g.rsvp] ? g.rsvp : "pending") === a.rsvp); if (q) L = L.filter(g => (g.name || "").includes(q) || (g.group || "").includes(q));
    return { stats, guests: L.slice(0, 300).map(gview), more: Math.max(0, L.length - 300) };
  }
  if (name === "add_guests") {
    const list = (Array.isArray(a.guests) ? a.guests : []).slice(0, 200).map(g => ({ name: clean(g && g.name, 80), count: gN(g || {}), phone: clean(g && g.phone, 30) || "", side: ["me", "wife", "both"].includes(g && g.side) ? g.side : "both",
      group: clean(g && g.group, 40) || "", food: clean(g && g.food, 60) || "", shuttle: !!(g && g.shuttle), rsvp: "pending", table: null, note: "", at: Date.now(), by })).filter(g => g.name);
    if (!list.length) throw new Error("guests is empty");
    const have = (await bref.collection("guests").get()).size; if (have + list.length > 1500) throw new Error("יותר מ-1500 שורות אורחים");
    const batch = db.batch(), ids = []; list.forEach(g => { const r = bref.collection("guests").doc(); ids.push(r.id); batch.set(r, g); }); await batch.commit();
    return { added: list.length, ids };
  }
  if (name === "set_guest_rsvp") {
    const ref = bref.collection("guests").doc(String(a.id || "")), s0 = await ref.get(); if (!s0.exists) throw new Error("no guest with id " + a.id + ". Use list_guests");
    if (!RSVP[a.rsvp]) throw new Error("rsvp must be one of " + Object.keys(RSVP).join(", "));
    const p = { rsvp: a.rsvp }; if (a.count != null) p.count = gN(a); if (typeof a.food === "string") p.food = clean(a.food, 60) || ""; if (typeof a.shuttle === "boolean") p.shuttle = a.shuttle; if (a.rsvp === "no") p.table = null;
    await ref.update(p); return gview({ id: ref.id, ...s0.data(), ...p });
  }
  if (name === "suggest_improvement") {
    const idea = clean(a.idea, 600); if (!idea) throw new Error("idea is required");
    const open = (await bref.collection("ideas").get()).docs.filter(d => d.data().status !== "done").length;
    if (open >= 50) throw new Error("יש כבר 50 רעיונות פתוחים. בני הזוג צריכים לעבור עליהם קודם");
    const ref = await bref.collection("ideas").add({ text: idea, why: clean(a.why, 400) || null, at: Date.now(), by, from: "Muse", status: "new" });
    return { saved: true, id: ref.id, note: "הרעיון נשמר באפליקציה, בהגדרות תחת 'רעיונות לשיפור'. בני הזוג יחליטו אם להעביר אותו לפיתוח." };
  }
  if (name === "list_vendors") {
    let V = (await bref.collection("vendors").get()).docs.map(d => ({ id: d.id, ...d.data() }));
    const sk = secOf(a.section); if (sk) V = V.filter(v => v.section === sk);
    return { vendors: V.map(vview), sections: Object.entries(SEC).map(([key, name]) => ({ key, name })), availability_values: AV };
  }
  if (name === "add_vendor_quote" || name === "update_vendor") {
    let ref, cur = null;
    if (name === "update_vendor") { ref = bref.collection("vendors").doc(String(a.id || "")); const s0 = await ref.get(); if (!s0.exists) throw new Error("no vendor with id " + a.id + ". Use list_vendors"); cur = s0.data(); }
    else {
      const nm = clean(a.name, 120); if (!nm) throw new Error("name is required");
      secOf(a.section);
      const same = (await bref.collection("vendors").get()).docs.find(d => normName(d.data().name) === normName(nm));
      if (same) { ref = same.ref; cur = same.data(); } else { ref = bref.collection("vendors").doc(); }
    }
    const p = {};
    const sk = secOf(a.section);
    if (name === "add_vendor_quote") { if (!cur) { p.name = clean(a.name, 120); p.section = sk || "other"; p.status = VS[a.status] ? a.status : "quote"; p.payments = []; p.at = Date.now(); p.by = by; p.via = "agent"; } else if (sk && (!cur.section || cur.section === "other")) p.section = sk; }
    else { if (typeof a.name === "string" && clean(a.name, 120)) p.name = clean(a.name, 120); if (sk) p.section = sk; }
    if (VS[a.status]) p.status = a.status;
    if (p.status && (!cur || cur.status !== p.status)) p.statusAt = Date.now();
    if (typeof a.price === "number" && isFinite(a.price) && a.price >= 0) p.price = a.price;
    if (typeof a.included === "string") p.incl = clean(a.included, 600);
    if (typeof a.phone === "string") p.phone = clean(a.phone, 40);
    if (typeof a.phone2 === "string") p.phone2 = clean(a.phone2, 40);
    if (a.main_phone === 2) { const p1 = p.phone ?? (cur && cur.phone) ?? "", p2 = p.phone2 ?? (cur && cur.phone2) ?? ""; if (p2) { p.phone = p2; p.phone2 = p1; } }
    if (typeof a.contact_name === "string") p.contact = clean(a.contact_name, 60);
    if (AV[a.availability]) p.avail = a.availability;
    if (typeof a.availability_note === "string") p.availNote = clean(a.availability_note, 200);
    if (Array.isArray(a.links)) p.links = linksOf(a.links);
    if (typeof a.lineup === "string") p.lineup = clean(a.lineup, 200);
    if (typeof a.sound_included === "boolean") p.sound = a.sound_included;
    if (typeof a.duration_hours === "number" && isFinite(a.duration_hours) && a.duration_hours >= 0) p.hours = a.duration_hours;
    if (typeof a.price_includes_vat === "boolean") p.vat = a.price_includes_vat;
    if (typeof a.distance_fee === "number" && isFinite(a.distance_fee) && a.distance_fee >= 0) p.distFee = a.distance_fee;
    if (typeof a.email === "string") p.email = clean(a.email, 120);
    if (typeof a.note === "string") p.note = clean(a.note, 800);
    if (okDay(a.valid_until)) p.validUntil = a.valid_until; else if (a.valid_until === "") p.validUntil = null;
    if (cur) await ref.update(p); else await ref.set(p);
    const v = { id: ref.id, ...(cur || {}), ...p };
    if (p.status === "closed" && (!cur || cur.status !== "closed")) {
      const cl = bref.collection("items").doc(CLOSE_BY_SEC[v.section] || "-"); const cs = await cl.get();
      if (cs.exists) { const ans = Object.assign({}, cs.data().ans || {}, { name: v.name }, v.phone ? { phone: v.phone } : {}, num(v.price) != null ? { price: v.price } : {}); await cl.update({ ans, done: true, doneAt: cs.data().doneAt || Date.now(), remAt: null }); }
      if (v.task) { const t = bref.collection("items").doc(v.task); if ((await t.get()).exists) await t.update({ done: true, doneAt: Date.now(), remAt: null }); }
    }
    return { vendor: vview(v), updated_existing: !!cur, ...(cur && name === "add_vendor_quote" ? { note: `"${cur.name}" כבר קיים (id ${ref.id}), עודכן ולא נוצרה כפילות` } : {}) };
  }
  if (name === "delete_vendor") {
    const ref = bref.collection("vendors").doc(String(a.id || "")); const s0 = await ref.get(); if (!s0.exists) throw new Error("no vendor with id " + a.id + ". Use list_vendors");
    await ref.delete(); return { deleted: a.id, name: s0.data().name };
  }
  if (name === "merge_vendors") {
    if (a.from_id === a.into_id) throw new Error("from_id and into_id are the same");
    const fr = bref.collection("vendors").doc(String(a.from_id || "")), to = bref.collection("vendors").doc(String(a.into_id || ""));
    const [f, t] = [await fr.get(), await to.get()]; if (!f.exists || !t.exists) throw new Error("vendor not found. Use list_vendors");
    const F = f.data(), T = t.data(), p = {};
    ["phone", "phone2", "email", "contact", "incl", "lineup", "availNote", "statusAt"].forEach(k => { if (!T[k] && F[k]) p[k] = F[k]; });
    ["price", "hours", "distFee", "sound", "vat"].forEach(k => { if (T[k] == null && F[k] != null) p[k] = F[k]; });
    if ((!T.section || T.section === "other") && F.section && F.section !== "other") p.section = F.section;
    if ((!T.avail || T.avail === "unknown") && F.avail) p.avail = F.avail;
    if (F.note && F.note !== T.note) p.note = [T.note, F.note].filter(Boolean).join("\n").slice(0, 800);
    const seen = new Set((T.links || []).map(l => l.url)); p.links = [...(T.links || []), ...(F.links || []).filter(l => !seen.has(l.url))].slice(0, 20);
    p.payments = [...(T.payments || []), ...(F.payments || [])];
    await to.update(p); await fr.delete();
    return { vendor: vview({ id: to.id, ...T, ...p }), removed: a.from_id };
  }
  if (name === "record_payment") {
    const ref = bref.collection("vendors").doc(String(a.vendor_id || "")); const s0 = await ref.get();
    if (!s0.exists) throw new Error("no vendor with id " + a.vendor_id + ". Use list_vendors");
    const pays = Array.isArray(s0.data().payments) ? s0.data().payments.slice() : [];
    if (a.payment_id) {
      const k = pays.findIndex(p => p && p.id === a.payment_id); if (k < 0) throw new Error("no payment with id " + a.payment_id);
      const p = Object.assign({}, pays[k]);
      if (typeof a.paid === "boolean") { p.paid = a.paid; p.paidAt = a.paid ? Date.now() : null; }
      if (typeof a.amount === "number" && a.amount > 0) p.amount = a.amount;
      if (okDay(a.due)) p.due = a.due;
      if (typeof a.label === "string") p.label = clean(a.label, 60);
      if (typeof a.note === "string") p.note = clean(a.note, 120);
      pays[k] = p;
    } else {
      if (!(typeof a.amount === "number" && a.amount > 0)) throw new Error("amount is required");
      if (pays.length >= 30) throw new Error("too many payments");
      pays.push({ id: rid(), label: clean(a.label, 60) || (pays.length ? "" : "מקדמה"), amount: a.amount, due: okDay(a.due) ? a.due : null, paid: !!a.paid, paidAt: a.paid ? Date.now() : null, note: clean(a.note, 120) || "" });
    }
    await ref.update({ payments: pays });
    return { vendor: vview({ id: ref.id, ...s0.data(), payments: pays }) };
  }
  if (name === "get_wedding_details") {
    const b = (await bref.get()).data() || {}, L = await items();
    const filled = L.filter(i => (i.ans && Object.keys(i.ans).length) || (Array.isArray(i.opts) && i.opts.length)).map(view);
    const M = await money(bref, b, L);
    return { wedding_date: b.wedding || null, days_left: b.wedding ? Math.round((Date.parse(b.wedding) - Date.parse(today)) / 864e5) : null, money: M.money, vendors: M.V.map(vview), details: filled,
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
        instructions: "ניהול ההכנות לחתונה של יעקב וחושן (בעברית). לתמונת מצב מהירה: get_summary. להוספה: add_task. לעדכון סטטוס או סימון כבוצע: קודם list_tasks לקבלת id ואז update_task, או update_tasks לכמה בבת אחת. מה שקרה (שיחה, מייל) נרשם ב-add_note ולא בכותרת. הצעת מחיר שהגיעה: add_vendor_quote. תשלום: record_payment. אורחים: list_guests, add_guests, set_guest_rsvp. כפילות ספקים: merge_vendors או delete_vendor. סכומים בשקלים. רעיון לשיפור האפליקציה עצמה: suggest_improvement. me = יעקב, wife = חושן. תאריכים ושעות בשעון ישראל." });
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
