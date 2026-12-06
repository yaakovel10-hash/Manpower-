#!/usr/bin/env bash
# One-time security setup. Run in Cloud Shell:  cd ~/mp && git pull && bash tools/security.sh
set -u
P=soldier-management-76628
B=gs://$P-backups
DEV_HASH=9fb43dd0e84efbf52e89473b7a160164aafe7744308a9c39555050be2578c7ce
cd "$(dirname "$0")/.."
ok(){ echo "  ✓ $*"; }; warn(){ echo "  ! $*"; }

echo "1/5 חוקי מסד הנתונים"
cp firestore.rules firestore.rules.bak
python3 tools/patch_rules.py firestore.rules | sed 's/^/  /'

echo "2/5 הרשאת מנהל בחשבון"
ACC=$(gcloud config get-value account 2>/dev/null)
H=$(printf %s "$ACC" | tr 'A-Z' 'a-z' | sha256sum | cut -d' ' -f1)
TOK=$(gcloud auth print-access-token)
if [ "$H" = "$DEV_HASH" ]; then
  LID=$(curl -s -X POST -H "Authorization: Bearer $TOK" -H "x-goog-user-project: $P" -H "Content-Type: application/json" \
    "https://identitytoolkit.googleapis.com/v1/projects/$P/accounts:lookup" -d "{\"email\":[\"$ACC\"]}" \
    | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("users",[{}])[0].get("localId",""))' 2>/dev/null)
  if [ -n "$LID" ]; then
    curl -s -o /dev/null -w "%{http_code}" -X POST -H "Authorization: Bearer $TOK" -H "x-goog-user-project: $P" -H "Content-Type: application/json" \
      "https://identitytoolkit.googleapis.com/v1/projects/$P/accounts:update" -d "{\"localId\":\"$LID\",\"customAttributes\":\"{\\\"admin\\\":true}\"}" | grep -q 200 \
      && ok "הוגדר" || warn "לא הצליח (האפליקציה עדיין מזהה אותך לפי טביעה)"
  else warn "החשבון לא נמצא באפליקציה"; fi
else warn "החשבון של Cloud Shell אינו חשבון המנהל, דילגתי"; fi

echo "3/5 גיבוי יומי"
gcloud services enable cloudscheduler.googleapis.com pubsub.googleapis.com --project $P -q >/dev/null 2>&1 && ok "שירותים הופעלו"
if ! gcloud storage buckets describe $B --project $P >/dev/null 2>&1; then
  L=$(gcloud firestore databases describe --database="(default)" --project $P --format="value(locationId)" 2>/dev/null)
  case "$L" in nam5) L=us;; eur3) L=eu;; "") L=us;; esac
  gcloud storage buckets create $B --project $P --location=$L --uniform-bucket-level-access -q >/dev/null && ok "דלי גיבוי נוצר ($L)"
fi
echo '{"rule":[{"action":{"type":"Delete"},"condition":{"age":14}}]}' > /tmp/lc.json
gcloud storage buckets update $B --lifecycle-file=/tmp/lc.json -q >/dev/null 2>&1 && ok "שמירה ל־14 יום"
NUM=$(gcloud projects describe $P --format="value(projectNumber)")
SA=$P@appspot.gserviceaccount.com
gcloud projects add-iam-policy-binding $P --member=serviceAccount:$SA --role=roles/datastore.importExportAdmin --condition=None -q >/dev/null 2>&1 && ok "הרשאת ייצוא"
for M in serviceAccount:$SA serviceAccount:service-$NUM@gcp-sa-firestore.iam.gserviceaccount.com; do
  gcloud storage buckets add-iam-policy-binding $B --member=$M --role=roles/storage.admin -q >/dev/null 2>&1
done; ok "הרשאות דלי"

echo "4/5 פריסה לשרת"
npm --prefix functions install --silent >/dev/null 2>&1
if npx -y firebase-tools@13 deploy --only firestore:rules --project $P; then ok "חוקים עודכנו"; rm -f firestore.rules.bak
else warn "החוקים לא עברו, מחזיר את הקודמים"; mv firestore.rules.bak firestore.rules; fi
npx -y firebase-tools@13 deploy --only functions --project $P --force

echo "5/5 סיום"
echo "  נשאר רק: Firebase Console → App Check → APIs → Cloud Firestore → לבדוק שרוב הבקשות 'מאומתות', ואז Enforce"
