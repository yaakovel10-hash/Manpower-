// מעקב כוח אדם – שמירת האפליקציה בטלפון כדי שתיפתח מיד, גם בלי אינטרנט.
// הנתונים עצמם (חיילים, אמל"ח וכו') נשמרים על ידי Firebase, לא כאן.
const CACHE = "manpower-v18";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.png",
  "./badge-96.png",
  "./icon-512.png",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js",
  "https://fonts.googleapis.com/css2?family=Karantina:wght@300;400;700&family=Secular+One&family=Assistant:wght@300..800&display=swap"
];
// קבצים חיצוניים שמותר לשמור: ספריות Firebase, גופנים וקורא ה-PDF
const CACHEABLE = [
  "https://www.gstatic.com/firebasejs/",
  "https://fonts.googleapis.com/",
  "https://fonts.gstatic.com/",
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/"
];

// the app's code lives in app.js?v=<version>; saving it here at install lets the phone keep it ready-compiled
async function cacheAppJs(html, c) {
  for (const name of ["app", "config", "icons"]) {
    const m = new RegExp(name + "\\.js\\?v=[0-9a-z]+").exec(html || "");
    if (!m) continue;
    const url = "./" + m[0];
    if (!(await c.match(url))) { try { await c.add(url); } catch (_) {} }
    // drop older versions
    for (const r of await c.keys()) { if (new RegExp("/" + name + "\\.js\\?v=").test(r.url) && !r.url.endsWith(m[0])) await c.delete(r); }
  }
}
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(async c => {
    await Promise.all(SHELL.map(u => c.add(u).catch(() => null)));
    const idx = await c.match("./index.html");
    if (idx) await cacheAppJs(await idx.text(), c);
  }).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k.startsWith("manpower-")).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// בודק ברקע אם עלתה גרסה חדשה של האפליקציה. אם כן – שומר אותה ומודיע לאפליקציה הפתוחה.
let checking = null;
function checkForUpdate() {
  if (checking) return checking;
  checking = (async () => {
    try {
      const res = await fetch("./index.html", { cache: "no-cache" }); // שואל את השרת "השתנה?" – אם לא, כמעט לא יורד כלום
      if (!res.ok) return;
      const fresh = await res.clone().text();
      const c = await caches.open(CACHE);
      const old = await c.match("./index.html");
      const oldText = old ? await old.text() : null;
      if (oldText === fresh) return;
      await cacheAppJs(fresh, c); // the new code first, so the new page never opens without it
      await c.put("./index.html", res);
      if (oldText !== null) {
        const list = await self.clients.matchAll({ type: "window" });
        list.forEach(cl => cl.postMessage({ type: "new-version" }));
      }
    } catch (_) {} finally { checking = null; }
  })();
  return checking;
}

// Android lock-screen status: the app hands over a small summary; it is shown as one quiet notification that is replaced in place.
// The server sends a "tick" every 15 minutes so "now / next" in the schedule moves on even when the app is closed.
const ST_KEY = "./__status.json";
async function stRead() { try { const c = await caches.open("mp-status"); const r = await c.match(ST_KEY); return r ? await r.json() : null; } catch (_) { return null; } }
async function stWrite(s) { try { const c = await caches.open("mp-status"); await c.put(ST_KEY, new Response(JSON.stringify(s), { headers: { "Content-Type": "application/json" } })); } catch (_) {} }
function ilNow() {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const g = t => (p.find(x => x.type === t) || {}).value || "";
  return { day: g("year") + "-" + g("month") + "-" + g("day"), m: (+g("hour")) * 60 + (+g("minute")) };
}
const hm = m => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
async function stShow(force) {
  const s = await stRead();
  const old = await self.registration.getNotifications({ tag: "mp-status" });
  if (!s || !s.on) { old.forEach(n => n.close()); return; }
  const N = ilNow(), today = s.day === N.day, P = today ? (s.P || []) : [];
  let cur = null, next = null;
  for (const x of P) { if (x.s <= N.m && N.m < x.e) cur = x; if (!next && x.s > N.m) next = x; }
  const head = cur ? "עכשיו: " + cur.t + " · עד " + hm(cur.e) : next ? "הבא: " + next.t + " ב-" + hm(next.s) : (s.unit || "מעקב כוח אדם");
  const parts = [];
  if (today && s.tot) parts.push(s.here + "/" + s.tot + " בבסיס");
  if (today && s.pend) parts.push(s.pend + " ממתינים לאישור");
  if (today && s.tk) parts.push(s.tk + " משימות פתוחות");
  if (today && s.alr) parts.push(s.alr + " דורשים טיפול");
  if (cur && next) parts.unshift("אחר כך: " + next.t + " ב-" + hm(next.s));
  const at = new Date(s.at || Date.now()).toLocaleTimeString("he-IL", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit" });
  const body = (parts.join(" · ") || "אין עדכונים להיום") + "\nעודכן " + at;
  const title = (s.unit && (cur || next) ? s.unit + " · " : "") + head;
  const sig = title + "|" + body;
  if (!force && old.length && old[0].data && old[0].data.sig === sig) return;
  await self.registration.showNotification(title, { body, tag: "mp-status", renotify: false, silent: true,
    icon: "icon-192.png", badge: "badge-96.png", lang: "he", dir: "rtl", data: { hash: "", sig } });
}
self.addEventListener("message", e => {
  const d = e.data || {};
  if (d.type === "check") e.waitUntil(checkForUpdate());
  if (d.type === "status") e.waitUntil(stWrite(d.snap || { on: false }).then(() => stShow(true)));
});

// a push from the server (works when the app is closed, iPhone included): show it
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { try { d = { data: { body: e.data.text() } }; } catch (__) {} }
  const m = d.data || {}, n = d.notification || {};
  if (m.kind === "tick") { e.waitUntil(stShow(true)); return; }
  const noEmoji = s => String(s || "").replace(/(?:\p{Extended_Pictographic}|[✓✔✗✘✕])\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*/gu, "").replace(/\s{2,}/g, " ").trim();
  const title = noEmoji(m.title || n.title) || "מעקב כוח אדם", body = noEmoji(m.body || n.body);
  // a new בקש"צ: approve or reject right from the notification
  const acts = m.act === "rq" && m.id ? [{ action: "rq-ok", title: "אישור" }, { action: "rq-no", title: "דחייה" }] : undefined;
  e.waitUntil(self.registration.showNotification(title, { body, tag: "mp-" + (m.tag || "push") + (m.id ? "-" + m.id : ""), renotify: true,
    icon: "icon-192.png", badge: "badge-96.png", lang: "he", dir: "rtl", actions: acts, data: { hash: m.hash || "", id: m.id || "", col: m.col || "", doc: m.doc || "" } }));
});

// tapping a notification opens the app on the right screen
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const hash = (e.notification.data && e.notification.data.hash) || "";
  const nd = e.notification.data || {}, id = nd.id || "", act = /^rq-(ok|no)$/.test(e.action || "") && id ? e.action : "";
  // the thing the notification is about: the app opens it and highlights it
  const go = nd.col && nd.doc ? nd.col + ":" + nd.doc : "";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const c = all.find(x => x.url.startsWith(self.registration.scope));
    if (c) { await c.focus(); c.postMessage(act ? { type: "act", act, id } : { type: "nav", hash, go }); return; }
    const q = act ? "?act=" + act + "&id=" + encodeURIComponent(id) : go ? "?go=" + encodeURIComponent(go) : "";
    await self.clients.openWindow(self.registration.scope + q + (hash ? "#" + hash : ""));
  })());
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (sameOrigin && /\/(recover|req|guide)\.html$/i.test(url.pathname)) return;
  if (sameOrigin && /\/luach(\/|$)/.test(url.pathname)) return; // לוח השנה הוא אפליקציה נפרדת עם קובץ שמירה משלו // דף השחזור תמיד מהרשת, בלי האפליקציה השמורה

  // דף האפליקציה: נפתח מיד מהעותק השמור, ובמקביל בודק אם יש גרסה חדשה
  if (req.mode === "navigate" || (sameOrigin && /\/(index\.html)?$/.test(url.pathname))) {
    e.respondWith((async () => {
      const hit = await caches.match("./index.html");
      if (hit) { e.waitUntil(checkForUpdate()); return hit; }
      try {
        const res = await fetch(req);
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put("./index.html", copy)); }
        return res;
      } catch (_) { return (await caches.match("./")) || Response.error(); }
    })());
    return;
  }

  // the app's code: a versioned file never changes, so the saved copy is always right
  if (sameOrigin && /\/(app|config)\.js$/.test(url.pathname) && url.searchParams.get("v")) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  // ספריות וגופנים: מהעותק השמור, ובמקביל מתעדכן מהרשת
  if (sameOrigin || CACHEABLE.some(p => req.url.startsWith(p))) {
    e.respondWith(
      caches.match(req).then(hit => {
        const net = fetch(req).then(res => {
          if (res && (res.ok || res.type === "opaque")) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
          return res;
        }).catch(() => hit);
        return hit || net;
      })
    );
  }
  // כל השאר (למשל התקשורת עם Firebase) עובר כרגיל
});
