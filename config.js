/* ====== הגדרות: הדביקו כאן את פרטי הפרויקט שלכם מ-Firebase ====== */
/* קריאת טבלאות מתמונה בעזרת Gemini (Firebase AI Logic). מפתח האתר של reCAPTCHA (Fraud Defense) שמחובר ל־App Check. ריק = קריאה רגילה בטלפון */
const RECAPTCHA_SITE_KEY = "6LefZSEuAAAAAKFkBHMfJSVMv6wFGJ013fgpVAbW";
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyC-g0AaFEYJQrqTbq11R5kl0-yEKPdSi8c",
  authDomain: "soldier-management-76628.firebaseapp.com",
  projectId: "soldier-management-76628",
  storageBucket: "soldier-management-76628.firebasestorage.app",
  messagingSenderId: "621410368808",
  appId: "1:621410368808:web:bd299df15b021a6367641d"
};
/* המייל של מנהל המערכת (חשבון Google). חייב להיות זהה לרשימה בקובץ firestore.rules */
const ADMIN_EMAILS = ["yaakovel10@gmail.com"];
/* התראות Push (גם כשהאפליקציה סגורה, גם באייפון): המפתח הציבורי מ-Firebase ← Project settings ← Cloud Messaging ← Web Push certificates */
const FCM_VAPID_KEY = "BBRDqq7BOcn5a_rGCkn9kY0NlAHctvbelHqzkPxNQafqIe7tw6WC2xunJOq2sXUfzHjNWQKlEsJtnw6Tg3Bkyzk";
/* ================================================================ */
