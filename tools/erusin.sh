#!/usr/bin/env bash
# לקראת האירוסין (erusin): הגדרה חד־פעמית. מריצים ב-Cloud Shell:
#   cd ~/mp && git pull && bash tools/erusin.sh
# 1. מוסיף לחוקי מסד הנתונים את ההרשאות של אפליקציית האירוסין (בלי לגעת בשאר החוקים)
# 2. מעלה את פונקציית השרת ששולחת תזכורות וסיכום בוקר
# בדיקה בלבד, בלי לשנות כלום: bash tools/erusin.sh check
set -u
P=soldier-management-76628
cd "$(dirname "$0")/.."
ok(){ echo "  ✓ $*"; }; warn(){ echo "  ! $*"; }

echo "0/2 בדיקת חיבור לחשבון"
gcloud config set project $P >/dev/null 2>&1
TOK=$(gcloud auth print-access-token 2>/dev/null)
[ -n "$TOK" ] || { warn "צריך לאשר גישה: אם קפץ חלון, לוחצים Authorize ומריצים שוב."; gcloud auth print-access-token >/dev/null; TOK=$(gcloud auth print-access-token 2>/dev/null); }
if ! npx -y firebase-tools@13 projects:list >/dev/null 2>&1; then
  echo ""
  echo "  צריך להתחבר מחדש ל-Firebase:"
  echo "  1. לוחצים על הקישור שיופיע עכשיו (Allow / אישור עם החשבון שלך)"
  echo "  2. מעתיקים את הקוד שמופיע בסוף"
  echo "  3. מדביקים אותו כאן ולוחצים Enter"
  echo ""
  npx -y firebase-tools@13 login --reauth --no-localhost || { warn "ההתחברות לא הצליחה. מריצים שוב את הפקודה."; exit 1; }
fi
ok "מחובר"

if [ "${1:-}" = "check" ]; then
echo "בדיקה: מה שמור בשרת (בלי לשנות כלום)"
python3 - "$P" "$TOK" <<'PY'
import sys, json, urllib.request
P, TOK = sys.argv[1], sys.argv[2]
H = {"Authorization": "Bearer " + TOK, "x-goog-user-project": P}
get = lambda u: json.load(urllib.request.urlopen(urllib.request.Request(u, headers=H)))
B = f"https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents"
val = lambda v: next(iter(v.values())) if isinstance(v, dict) and v else v
try:
    rel = get(f"https://firebaserules.googleapis.com/v1/projects/{P}/releases/cloud.firestore")
    src = get("https://firebaserules.googleapis.com/v1/" + rel["rulesetName"])["source"]["files"][0]["content"]
    print("  חוקים: " + ("✓ ההרשאות של האפליקציה קיימות" if "erusin begin" in src else "✗ ההרשאות של האפליקציה חסרות"))
except Exception as e: print("  ! לא הצלחתי לקרוא את החוקים:", e)
boards = get(B + "/erusinBoards?pageSize=50").get("documents", [])
joins = get(B + "/erusinJoin?pageSize=100").get("documents", [])
jb = {}
for j in joins: jb.setdefault(val(j["fields"].get("board", {})), []).append(j["name"].split("/")[-1][:4] + "…")
print(f"  רשימות: {len(boards)}")
for b in boards:
    f = b["fields"]; bid = b["name"].split("/")[-1]
    mem = [val(x) for x in (f.get("members", {}).get("arrayValue", {}).get("values", []))]
    info = f.get("memberInfo", {}).get("mapValue", {}).get("fields", {})
    names = [val(info.get(u, {}).get("mapValue", {}).get("fields", {}).get("n", {})) or "?" for u in mem]
    tok = val(f.get("tok", {})) or ""
    def cnt(sub):
        try: return len(get(B + f"/erusinBoards/{bid}/{sub}?pageSize=1000").get("documents", []))
        except Exception: return "?"
    docs = []
    try: docs = get(B + f"/erusinBoards/{bid}/docs?pageSize=300").get("documents", [])
    except Exception: pass
    photos = sum(1 for d in docs if val(d.get("fields", {}).get("kind", {})) == "photo")
    print(f"  • רשימה {bid[:6]}…  חברים: {', '.join(names)}")
    print(f"      משימות: {cnt('items')}  ספקים: {cnt('vendors')}  אורחים: {cnt('guests')}  תמונות: {photos}  מסמכים: {len(docs) - photos}  קישור הזמנה: {'✓ קיים' if tok and bid in jb and any(t.startswith(tok[:4]) for t in jb[bid]) else '✗ חסר'}")
pushes = get(B + "/erusinPush?pageSize=100").get("documents", [])
print(f"  טלפונים עם התראות: {len(pushes)}")
PY
exit 0
fi

echo "1/2 חוקי מסד הנתונים"
python3 - "$P" "$TOK" <<'PY'
import sys, json, urllib.request, re, os
P, TOK = sys.argv[1], sys.argv[2]
src = None
try:  # the rules that are live right now
    H = {"Authorization": "Bearer " + TOK, "x-goog-user-project": P}
    rel = json.load(urllib.request.urlopen(urllib.request.Request(f"https://firebaserules.googleapis.com/v1/projects/{P}/releases/cloud.firestore", headers=H)))
    rs = json.load(urllib.request.urlopen(urllib.request.Request("https://firebaserules.googleapis.com/v1/" + rel["rulesetName"], headers=H)))
    src = rs["source"]["files"][0]["content"]
    print("  ✓ נקראו החוקים הפעילים")
except Exception as e:
    if os.path.exists("firestore.rules"):
        src = open("firestore.rules", encoding="utf-8").read(); print("  ! לא הצלחתי לקרוא את החוקים הפעילים, משתמש בקובץ המקומי")
    else:
        print("  ! אין חוקים לעדכן"); sys.exit(1)
if os.path.exists("firestore.rules"):
    open("firestore.rules.bak", "w", encoding="utf-8").write(open("firestore.rules", encoding="utf-8").read())
BLOCK = r'''
    // ---- erusin begin: לקראת האירוסין ----
    match /erusinBoards/{b} {
      function eMember() { return request.auth != null && request.auth.uid in get(/databases/$(database)/documents/erusinBoards/$(b)).data.members; }
      allow read: if request.auth != null && request.auth.uid in resource.data.members;
      allow create: if request.auth != null && request.resource.data.owner == request.auth.uid && request.resource.data.members == [request.auth.uid];
      allow update: if request.auth != null && ((request.auth.uid in resource.data.members
          && (request.auth.uid == resource.data.owner || !request.resource.data.diff(resource.data).affectedKeys().hasAny(['wife', 'owner'])))
        || (request.resource.data.diff(resource.data).affectedKeys().hasOnly(['members', 'memberInfo', 'via'])
            && request.resource.data.members == resource.data.members.concat([request.auth.uid])
            && get(/databases/$(database)/documents/erusinJoin/$(request.resource.data.via)).data.board == b));
      allow delete: if request.auth != null && resource.data.owner == request.auth.uid;
      // a task only for Yaakov and Hoshen (priv) is hidden from anyone else on the list
      function eCouple(d) { return request.auth.uid == d.owner || ('wife' in d && d.wife == request.auth.uid) || (!('wife' in d) && d.members.size() > 1 && d.members[1] == request.auth.uid); }
      function eIsCouple() { return eCouple(get(/databases/$(database)/documents/erusinBoards/$(b)).data); }
      match /items/{i} {
        allow read, delete: if eMember() && (eIsCouple() || resource.data.get('priv', true) == false);
        allow create: if eMember() && (eIsCouple() || request.resource.data.get('priv', true) == false);
        allow update: if eMember() && (eIsCouple() || (resource.data.get('priv', true) == false && request.resource.data.get('priv', true) == false));
      }
      match /ideas/{x} { allow read, write: if eMember(); }
      match /vendors/{v} { allow read, write: if eMember(); }
      match /guests/{g} { allow read, write: if eMember(); }
      match /docs/{d} {
        allow read, write: if eMember();
        match /parts/{p} {
          allow read, delete: if eMember();
          allow create, update: if eMember() && request.resource.data.keys().hasOnly(['d']) && request.resource.data.d is string && request.resource.data.d.size() <= 900000;
        }
      }
    }
    match /erusinJoin/{t} {
      allow get: if request.auth != null;
      allow create: if request.auth != null && request.auth.uid in getAfter(/databases/$(database)/documents/erusinBoards/$(request.resource.data.board)).data.members;
      allow delete: if request.auth != null && request.auth.uid in get(/databases/$(database)/documents/erusinBoards/$(resource.data.board)).data.members;
    }
    match /erusinKeys/{k} {
      allow create: if request.auth != null && request.resource.data.uid == request.auth.uid
        && request.auth.uid in get(/databases/$(database)/documents/erusinBoards/$(request.resource.data.board)).data.members;
      allow read, delete: if request.auth != null && resource.data.uid == request.auth.uid;
    }
    match /erusinPush/{t} {
      allow create, update: if request.auth != null && request.resource.data.uid == request.auth.uid;
      allow delete: if request.auth != null && resource.data.uid == request.auth.uid;
    }
    // ---- erusin end ----
'''
s = re.sub(r"\n\s*// ---- erusin begin.*?// ---- erusin end ----\n", "", src, flags=re.S)
k = s.find("match /databases/{database}/documents")
if k < 0: print("  ! מבנה החוקים לא מוכר, לא שיניתי"); sys.exit(1)
k = s.find("documents", k)
k = s.find("{", k) + 1
s = s[:k] + BLOCK + s[k:]
open("firestore.rules", "w", encoding="utf-8").write(s)
if s == src:
    print("  ✓ ההרשאות כבר מעודכנות"); sys.exit(3)
print("  ✓ נוספו ההרשאות של אפליקציית האירוסין")
PY
RC=$?
if [ $RC -eq 3 ]; then ok "אין צורך להעלות חוקים"
elif [ $RC -ne 0 ]; then warn "עצרתי. שלח צילום של המסך הזה."; exit 1
else
  npx -y firebase-tools@13 deploy --only firestore:rules --project $P --force >/tmp/e1.log 2>&1 && ok "החוקים עלו" || { tail -20 /tmp/e1.log; warn "החוקים לא עלו. שלח צילום של המסך הזה."; exit 1; }
fi

echo "2/2 תזכורות, סיכום בוקר וחיבור ל-Muse"
npm --prefix functions install --silent >/dev/null 2>&1
npx -y firebase-tools@13 deploy --only functions:erusinTick,functions:erusinMcp,functions:erusinDay --project $P --force >/tmp/e2.log 2>&1 && ok "הפונקציה עלתה" || { tail -25 /tmp/e2.log; warn "הפונקציה לא עלתה. שלח צילום של המסך הזה."; exit 1; }
echo ""
echo "סיימנו. אפשר לפתוח את האפליקציה: https://yaakovel10-hash.github.io/erusin/"
