#!/usr/bin/env bash
# לוח שנה: הרשאה למשימות (Google Tasks). מריצים פעם אחת ב-Cloud Shell:
#   cd ~/mp && git pull && bash tools/luachtasks.sh
set -u
P=soldier-management-76628
cd "$(dirname "$0")/.."
echo "מפעיל את שירות המשימות של גוגל..."
gcloud services enable tasks.googleapis.com --project $P && echo "  ✓ שירות המשימות פעיל"
echo "מעדכן את החיבור לגוגל (לוקח כמה דקות)..."
npm --prefix functions install --silent >/dev/null 2>&1
npx -y firebase-tools@13 deploy --only functions:gcalStart,functions:gcalCallback,functions:gcalToken,functions:gcalLogout --project $P --force \
 && echo "  ✓ הכול מוכן. בלוח השנה: ☰ ← יומן גוגל ← התנתקות, ואז להתחבר שוב ולאשר גם את המשימות."
