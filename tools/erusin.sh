#!/usr/bin/env bash
# לקראת האירוסין (erusin): הגדרה חד־פעמית. מריצים ב-Cloud Shell:
#   cd ~/mp && git pull && bash tools/erusin.sh
# 1. מוסיף לחוקי מסד הנתונים את ההרשאות של אפליקציית האירוסין (בלי לגעת בשאר החוקים)
# 2. מעלה את פונקציית השרת ששולחת תזכורות וסיכום בוקר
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
      allow update: if request.auth != null && (request.auth.uid in resource.data.members
        || (request.resource.data.diff(resource.data).affectedKeys().hasOnly(['members', 'memberInfo', 'via'])
            && request.resource.data.members == resource.data.members.concat([request.auth.uid])
            && get(/databases/$(database)/documents/erusinJoin/$(request.resource.data.via)).data.board == b));
      allow delete: if request.auth != null && resource.data.owner == request.auth.uid;
      match /items/{i} { allow read, write: if eMember(); }
    }
    match /erusinJoin/{t} {
      allow get: if request.auth != null;
      allow create: if request.auth != null && request.auth.uid in getAfter(/databases/$(database)/documents/erusinBoards/$(request.resource.data.board)).data.members;
      allow delete: if request.auth != null && request.auth.uid in get(/databases/$(database)/documents/erusinBoards/$(resource.data.board)).data.members;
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

echo "2/2 תזכורות וסיכום בוקר"
npm --prefix functions install --silent >/dev/null 2>&1
npx -y firebase-tools@13 deploy --only functions:erusinTick --project $P --force >/tmp/e2.log 2>&1 && ok "הפונקציה עלתה" || { tail -25 /tmp/e2.log; warn "הפונקציה לא עלתה. שלח צילום של המסך הזה."; exit 1; }
echo ""
echo "סיימנו. אפשר לפתוח את האפליקציה: https://yaakovel10-hash.github.io/erusin/"
