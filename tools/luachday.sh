#!/usr/bin/env bash
# התראת התאריך העברי של לוח השנה. מריצים פעם אחת ב-Cloud Shell:
#   cd ~/mp && git pull && bash tools/luachday.sh
set -u
P=soldier-management-76628
cd "$(dirname "$0")/.."
echo "מעלה את הפונקציות (לוקח כמה דקות)..."
npm --prefix functions install --silent >/dev/null 2>&1
npx -y firebase-tools@13 deploy --only functions:luachDaySub,functions:luachDayTick --project $P --force
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" -d '{}' "https://us-central1-$P.cloudfunctions.net/luachDaySub")
[ "$C" = "200" ] && echo "  ✓ הכול מוכן. בלוח השנה: גלגל השיניים ← התראה עם התאריך העברי ← מוצגת." || echo "  ! משהו לא תקין (קוד $C). שלח צילום של המסך הזה."
