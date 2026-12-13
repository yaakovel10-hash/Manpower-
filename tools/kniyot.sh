#!/usr/bin/env bash
# רשימת קניות (kniyot): הגדרה חד־פעמית. מריצים ב-Cloud Shell:
#   cd ~/mp && git pull && bash tools/kniyot.sh
# 1. מוסיף לחוקי מסד הנתונים את ההרשאות של רשימות הקניות (בלי לגעת בשאר החוקים)
# 2. מעלה את פונקציות השרת: מחירים מהרשתות כל שעה, ותזכורות
# 3. מריץ עדכון מחירים ראשון ובודק שהגיעו מחירים
set -u
P=soldier-management-76628
cd "$(dirname "$0")/.."
ok(){ echo "  ✓ $*"; }; warn(){ echo "  ! $*"; }

MODE=${1:-all}
if [ "$MODE" = "show" ]; then
  # מצב נוכחי בלבד, בלי להריץ כלום: מה יש מכל רשת, ומה השרת כתב בשעה האחרונה
  TOK=$(gcloud auth print-access-token 2>/dev/null)
  R=$(curl -s -H "Authorization: Bearer $TOK" -H "x-goog-user-project: $P" "https://firestore.googleapis.com/v1/projects/$P/databases/(default)/documents/shopPrices/current?mask.fieldPaths=at&mask.fieldPaths=chains")
  python3 - "$R" <<'PY'
import sys, json, time
d = json.loads(sys.argv[1]); f = d.get("fields") or {}
at = int((f.get("at") or {}).get("integerValue") or 0)
print("last update: %d min ago" % ((time.time()*1000-at)/60000))
ch = ((f.get("chains") or {}).get("mapValue") or {}).get("fields") or {}
for k, v in sorted(ch.items()):
    x = (v.get("mapValue") or {}).get("fields") or {}
    g = lambda n: list((x.get(n) or {}).values())[0] if x.get(n) else ""
    print(("  OK  " if g("ok") is True else "  --  ") + k + "  " + str(g("n") or "") + "  " + str(g("err") or ""))
PY
  echo "---- server log (last hour) ----"
  gcloud logging read 'textPayload:"shopPrices"' --project $P --freshness=1h --limit 40 --format='value(timestamp.date("%H:%M:%S"),textPayload)' 2>&1 | head -40
  exit 0
fi
if [ "$MODE" != "check" ]; then
echo "0/3 בדיקת חיבור לחשבון"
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

echo "1/3 חוקי מסד הנתונים"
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
    // ---- kniyot begin: רשימת קניות ----
    match /shopLists/{l} {
      function kMember() { return request.auth != null && request.auth.uid in get(/databases/$(database)/documents/shopLists/$(l)).data.members; }
      allow read: if request.auth != null && request.auth.uid in resource.data.members;
      allow create: if request.auth != null && request.resource.data.owner == request.auth.uid && request.resource.data.members == [request.auth.uid];
      allow update: if request.auth != null && (request.auth.uid in resource.data.members
        || (request.resource.data.diff(resource.data).affectedKeys().hasOnly(['members', 'memberInfo', 'via'])
            && request.resource.data.members == resource.data.members.concat([request.auth.uid])
            && get(/databases/$(database)/documents/shopJoin/$(request.resource.data.via)).data.list == l));
      allow delete: if request.auth != null && resource.data.owner == request.auth.uid;
      match /items/{i} { allow read, write: if kMember(); }
      match /reminders/{r} { allow read, write: if kMember(); }
    }
    match /shopJoin/{t} {
      allow get: if request.auth != null;
      allow create: if request.auth != null && request.auth.uid in getAfter(/databases/$(database)/documents/shopLists/$(request.resource.data.list)).data.members;
      allow delete: if request.auth != null && request.auth.uid in get(/databases/$(database)/documents/shopLists/$(resource.data.list)).data.members;
    }
    match /shopPush/{t} {
      allow create, update: if request.auth != null && request.resource.data.uid == request.auth.uid;
      allow delete: if request.auth != null && resource.data.uid == request.auth.uid;
    }
    match /shopPrices/{d} { allow read: if request.auth != null; }
    // ---- kniyot end ----
'''
s = re.sub(r"\n\s*// ---- kniyot begin.*?// ---- kniyot end ----\n", "", src, flags=re.S)
k = s.find("match /databases/{database}/documents")
if k < 0: print("  ! מבנה החוקים לא מוכר, לא שיניתי"); sys.exit(1)
k = s.find("documents", k)
k = s.find("{", k) + 1
s = s[:k] + BLOCK + s[k:]
open("firestore.rules", "w", encoding="utf-8").write(s)
if s == src:
    print("  ✓ ההרשאות כבר מעודכנות"); sys.exit(3)
print("  ✓ נוספו ההרשאות של רשימות הקניות")
PY
RC=$?
if [ $RC -eq 3 ]; then ok "אין צורך להעלות חוקים"
elif [ $RC -ne 0 ]; then warn "עצרתי. שלח צילום של המסך הזה."; exit 1
else
  npx -y firebase-tools@13 deploy --only firestore:rules --project $P --force >/tmp/k1.log 2>&1 && ok "החוקים עלו" || { tail -20 /tmp/k1.log; warn "החוקים לא עלו. שלח צילום של המסך הזה."; exit 1; }
fi

echo "2/3 פונקציות השרת (מחירים ותזכורות)"
npm --prefix functions install --silent >/dev/null 2>&1
npx -y firebase-tools@13 deploy --only functions:shopPricesIL,functions:shopRemindTick --project $P --force >/tmp/k2.log 2>&1 && ok "הפונקציות עלו (המחירים מתל אביב)" || { tail -25 /tmp/k2.log; warn "הפונקציות לא עלו. שלח צילום של המסך הזה."; exit 1; }
# the old US price function, if still there
npx -y firebase-tools@13 functions:delete shopPrices --region us-central1 --project $P --force >/dev/null 2>&1 && ok "הגרסה הישנה נמחקה" || true

else TOK=$(gcloud auth print-access-token 2>/dev/null); fi

echo "3/3 עדכון מחירים (עד 8 דקות)"
START=$(($(date +%s) * 1000))
J=$(gcloud scheduler jobs list --project $P --location me-west1 --format="value(name)" 2>/dev/null | grep -i shoppricesil | head -1)
[ -n "$J" ] && gcloud scheduler jobs run "$J" --project $P --location me-west1 -q >/dev/null 2>&1 && ok "התחיל" || warn "לא הצלחתי להפעיל עכשיו, יתעדכן בעצמו תוך שעה"
for i in $(seq 1 32); do
  sleep 15
  R=$(curl -s -H "Authorization: Bearer $TOK" -H "x-goog-user-project: $P" "https://firestore.googleapis.com/v1/projects/$P/databases/(default)/documents/shopPrices/current?mask.fieldPaths=at&mask.fieldPaths=chains")
  python3 - "$R" "$START" <<'PY' && exit 0
import sys, json, time
try: d = json.loads(sys.argv[1])
except Exception: sys.exit(1)
f = d.get("fields") or {}
at = int((f.get("at") or {}).get("integerValue") or 0)
if at < int(sys.argv[2]): sys.exit(1)
ch = ((f.get("chains") or {}).get("mapValue") or {}).get("fields") or {}
good = [k for k, v in ch.items() if (((v.get("mapValue") or {}).get("fields") or {}).get("ok") or {}).get("booleanValue")]
print("  ✓ הגיעו מחירים מ-%d מתוך %d רשתות" % (len(good), len(ch)))
for k, v in ch.items():
    e = (((v.get("mapValue") or {}).get("fields") or {}).get("err") or {}).get("stringValue")
    if k not in good: print("    ! %s: %s" % (k, e or "לא ידוע"))
print("  הכול מוכן. אפשר לפתוח את רשימת הקניות.")
PY
done
warn "המחירים עוד לא הגיעו. זה בסדר, הם יתעדכנו בעצמם בשעה הקרובה."
