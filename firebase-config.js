/* 把 Firebase 主控台「專案設定 → 一般 → 你的應用程式 → SDK 設定」裡的 firebaseConfig 貼到這裡。
   這些值不是密碼，放在網頁裡是正常的；真正的保護靠 firestore.rules。 */
export const firebaseConfig = {
  apiKey: "AIzaSyDd8sp5I8WglcdEC6WPO--DCoFAA3U_Bw8",
  authDomain: "uav-cours.firebaseapp.com",
  projectId: "uav-cours",
  storageBucket: "uav-cours.firebasestorage.app",
  messagingSenderId: "1015183145304",
  appId: "1:1015183145304:web:50fa38aa9ba6d40cf38d2d"
};
/* 學員帳號在系統內部用的 Email 網域（不會真的寄信，不用改） */
export const STUDENT_EMAIL_DOMAIN = "students.uav-cours.firebaseapp.com";
/* 老師帳號的內部 Email 網域：老師輸入「admin」等同 admin@uav-cours.firebaseapp.com（不會真的寄信，不用改） */
export const TEACHER_EMAIL_DOMAIN = "uav-cours.firebaseapp.com";
