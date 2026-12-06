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
/* מנהל המערכת: טביעת SHA-256 של המייל בלבד (המייל עצמו לא נשמר בקוד). אפשר גם הרשאת admin בחשבון */
const ADMIN_HASHES = ["9fb43dd0e84efbf52e89473b7a160164aafe7744308a9c39555050be2578c7ce"];
/* התראות Push (גם כשהאפליקציה סגורה, גם באייפון): המפתח הציבורי מ-Firebase ← Project settings ← Cloud Messaging ← Web Push certificates */
const FCM_VAPID_KEY = "BBRDqq7BOcn5a_rGCkn9kY0NlAHctvbelHqzkPxNQafqIe7tw6WC2xunJOq2sXUfzHjNWQKlEsJtnw6Tg3Bkyzk";
/* ================================================================ */
