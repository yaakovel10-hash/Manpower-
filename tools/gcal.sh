#!/usr/bin/env bash
# חיבור קבוע ליומן גוגל (וגם למשימות) עבור לוח השנה. מריצים פעם אחת ב-Cloud Shell, בלי שאלות:
#   cd ~/mp && git pull && bash tools/gcal.sh
set -u
P=soldier-management-76628
cd "$(dirname "$0")/.."
echo "1/4 מפעיל את שירותי גוגל הדרושים..."
gcloud services enable secretmanager.googleapis.com tasks.googleapis.com identitytoolkit.googleapis.com --project $P >/dev/null && echo "  ✓"
echo "2/4 לוקח את פרטי הכניסה של גוגל מהגדרות הפרויקט..."
TOK=$(gcloud auth print-access-token)
J=$(curl -s -H "Authorization: Bearer $TOK" -H "x-goog-user-project: $P" "https://identitytoolkit.googleapis.com/admin/v2/projects/$P/defaultSupportedIdpConfigs/google.com")
ID=$(echo "$J" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("clientId",""))' 2>/dev/null)
SEC=$(echo "$J" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("clientSecret",""))' 2>/dev/null)
if [ -z "$ID" ] || [ -z "$SEC" ]; then echo "  ! לא הצלחתי לקרוא את פרטי הכניסה. שלח צילום של המסך הזה."; echo "$J" | head -c 400; exit 1; fi
echo "  ✓ נמצא: ${ID:0:12}…"
echo "3/4 שומר אותם כסוד בשרת ומעלה את הפונקציות (כמה דקות)..."
printf %s "$ID"  | npx -y firebase-tools@13 functions:secrets:set GCAL_ID --data-file=- --project $P --force >/dev/null 2>&1 || printf %s "$ID" | npx -y firebase-tools@13 functions:secrets:set GCAL_ID --data-file=- --project $P
printf %s "$SEC" | npx -y firebase-tools@13 functions:secrets:set GCAL_SECRET --data-file=- --project $P --force >/dev/null 2>&1 || printf %s "$SEC" | npx -y firebase-tools@13 functions:secrets:set GCAL_SECRET --data-file=- --project $P
npm --prefix functions install --silent >/dev/null 2>&1
npx -y firebase-tools@13 deploy --only functions:gcalStart,functions:gcalCallback,functions:gcalToken,functions:gcalLogout --project $P --force
echo "4/4 בדיקה"
C=$(curl -s -o /dev/null -w "%{http_code}" "https://us-central1-$P.cloudfunctions.net/gcalStart?sid=$(python3 -c "import secrets;print(secrets.token_hex(24))")")
[ "$C" = "302" ] && echo "  ✓ הכול מוכן. אפשר להתחבר לגוגל בלוח השנה." || echo "  ! משהו לא תקין (קוד $C). שלח צילום של המסך הזה."
