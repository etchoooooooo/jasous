/*
 * إعدادات Firebase
 * ----------------
 * بدّل هاد القيم بالقيم ديال المشروع ديالك:
 * Firebase Console → Project settings (⚙️) → Your apps → Web app → SDK setup and configuration → Config
 *
 * ⚠️ إلا خليتي apiKey ولا databaseURL خاويين، اللعبة كتخدم فـ"الوضع التجريبي المحلي":
 *    كلشي كيتخزن فالمتصفح (localStorage) وكتقدر تجرب بزاف ديال tabs فنفس المتصفح،
 *    ولكن التيليفونات الحقيقية ما غاديش يتّاصلو. للنهار ديال الحدث خاصك تعمر هاد القيم.
 *
 * ملاحظة: هاد القيم ماشي سرية (كتبان لأي واحد فتح الموقع). الحماية الحقيقية كتجي من
 * القواعد (database.rules.json) ومن Authentication.
 */
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyBdwibWf0vGKi2SWAaXkN0ZlhrULR4ZHvg",
  authDomain: "jasous-club-ygtz.firebaseapp.com",
  databaseURL: "https://jasous-club-ygtz-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "jasous-club-ygtz",
  storageBucket: "jasous-club-ygtz.firebasestorage.app",
  messagingSenderId: "947059747948",
  appId: "1:947059747948:web:7ac30a57d566d58ffebc49"
};
