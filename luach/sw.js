// לוח השנה עבר ל-yaakovel10-hash.github.io/Luach. הקובץ הזה רק מסיר את עצמו.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.registration.unregister()));
