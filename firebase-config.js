/* 把 Firebase 主控台「專案設定 → 一般 → 你的應用程式 → SDK 設定」裡的 firebaseConfig 貼到這裡。
   這些值不是密碼，放在網頁裡是正常的；真正的保護靠 firestore.rules。 */
export const firebaseConfig = {
  apiKey: "請填入",
  authDomain: "請填入.firebaseapp.com",
  projectId: "請填入",
  storageBucket: "請填入.appspot.com",
  messagingSenderId: "請填入",
  appId: "請填入"
};
/* 學員帳號在系統內部用的 Email 網域（不會真的寄信，不用改） */
export const STUDENT_EMAIL_DOMAIN = "students.example.com";
{
  "firestore": { "rules": "firestore.rules" },
  "hosting": {
    "public": "public",
    "ignore": ["firebase.json", "**/.*"],
    "headers": [{ "source": "**", "headers": [{ "key": "Cache-Control", "value": "no-cache" }] }]
  }
}
