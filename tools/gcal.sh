#!/usr/bin/env bash
# חיבור קבוע ליומן גוגל עבור לוח השנה. מריצים פעם אחת ב-Cloud Shell:
#   cd ~/mp && git pull && bash tools/gcal.sh
set -u
P=soldier-management-76628
cd "$(dirname "$0")/.."
echo "0/3 מפעיל את שירותי גוגל הדרושים (סודות, משימות)..."
gcloud services enable secretmanager.googleapis.com tasks.googleapis.com --project $P && sleep 20
echo "1/3 שומר את פרטי הכניסה של גוגל כסוד בשרת"
echo "   הדבק את ה-Client ID (מסתיים ב-.apps.googleusercontent.com) ולחץ Enter:"
npx -y firebase-tools@13 functions:secrets:set GCAL_ID --project $P
echo "   הדבק את ה-Client secret ולחץ Enter:"
npx -y firebase-tools@13 functions:secrets:set GCAL_SECRET --project $P
echo "2/3 מעלה את הפונקציות"
npm --prefix functions install --silent >/dev/null 2>&1
npx -y firebase-tools@13 deploy --only functions:gcalStart,functions:gcalCallback,functions:gcalToken,functions:gcalLogout --project $P --force
echo "3/3 בדיקה"
C=$(curl -s -o /dev/null -w "%{http_code}" "https://us-central1-$P.cloudfunctions.net/gcalStart?sid=$(head -c 24 /dev/urandom | xxd -p -c 99)")
[ "$C" = "302" ] && echo "  ✓ הכול מוכן. אפשר לחזור ללוח השנה וללחוץ 'התחברות לגוגל'." || echo "  ! משהו לא תקין (קוד $C). שלח צילום של המסך הזה."
