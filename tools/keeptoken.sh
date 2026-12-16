#!/usr/bin/env bash
# רשימת קניות: חיבור חשבון עזר ל-Google Keep (דרך לא רשמית). מריצים ב-Cloud Shell:
#   cd ~/mp && git pull && bash tools/keeptoken.sh
# מבקש את כתובת חשבון העזר ואת סיסמת האפליקציה שלו, מנסה לקבל מפתח קבוע,
# בודק שהוא נכנס ל-Keep, ושומר אותו בכספת הסודות של Firebase. המפתח לא מוצג על המסך.
set -u
P=soldier-management-76628
cd "$(dirname "$0")/.."
ok(){ echo "  ✓ $*"; }; warn(){ echo "  ! $*"; }

echo "1/3 התקנת כלים"
python3 -m pip install -q --user gpsoauth gkeepapi >/dev/null 2>&1 || python3 -m pip install -q --user --break-system-packages gpsoauth gkeepapi >/dev/null 2>&1
python3 -c "import gpsoauth, gkeepapi" 2>/dev/null && ok "מוכן" || { warn "ההתקנה לא הצליחה. שלח צילום."; exit 1; }

echo "2/3 כניסה לחשבון העזר"
echo "  Email:"
read -r KEEP_EMAIL
echo "  oauth_token (or app password):"
read -rs KEEP_PW; echo
export KEEP_EMAIL KEEP_PW
python3 - <<'PY' > /tmp/kt.out 2>/tmp/kt.err
import os, sys, uuid, gpsoauth, gkeepapi
em = os.environ["KEEP_EMAIL"].strip(); pw = os.environ["KEEP_PW"].strip()
aid = uuid.uuid4().hex[:16]
if pw.startswith("oauth2_"):
    r = gpsoauth.exchange_token(em, pw, aid)   # code copied from accounts.google.com/EmbeddedSetup
else:
    r = gpsoauth.perform_master_login(em, pw.replace(" ", ""), aid)
t = r.get("Token")
if not t:
    sys.stderr.write("NO_TOKEN %s %s\n" % (r.get("Error", ""), r.get("Info", ""))); sys.exit(2)
k = gkeepapi.Keep()
k.authenticate(em, t)
notes = [n for n in k.all() if not n.trashed]
lists = [n for n in notes if isinstance(n, gkeepapi.node.List)]
sys.stderr.write("KEEP_OK notes=%d lists=%d\n" % (len(notes), len(lists)))
print(t)
PY
RC=$?
unset KEEP_PW
if [ $RC -ne 0 ]; then
  echo "  ---- details ----"; tail -3 /tmp/kt.err
  warn "לא הצלחתי להיכנס. שלח צילום של המסך הזה."; rm -f /tmp/kt.out; exit 1
fi
ok "נכנסתי ל-Keep של חשבון העזר"; grep -o "KEEP_OK.*" /tmp/kt.err

echo "3/3 שמירה בכספת הסודות"
npx -y firebase-tools@13 functions:secrets:set KEEP_MASTER --data-file=/tmp/kt.out --project $P --force >/tmp/kt.log 2>&1 && ok "המפתח נשמר" || { tail -5 /tmp/kt.log; warn "השמירה לא הצליחה"; rm -f /tmp/kt.out; exit 1; }
printf %s "$KEEP_EMAIL" > /tmp/kt.em
npx -y firebase-tools@13 functions:secrets:set KEEP_EMAIL --data-file=/tmp/kt.em --project $P --force >/tmp/kt.log 2>&1 && ok "הכתובת נשמרה" || warn "הכתובת לא נשמרה"
rm -f /tmp/kt.out /tmp/kt.em /tmp/kt.err
echo "  הכול מוכן. ספר ל-Claude שזה עבד."
