import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyCgfgU8PkkXBh7piyM9zSofkRk7sv839mQ",
  authDomain: "vasana-shops.firebaseapp.com",
  projectId: "vasana-shops",
  storageBucket: "vasana-shops.firebasestorage.app",
  messagingSenderId: "692738550626",
  appId: "1:692738550626:web:b37167582785e929a89a3b",
  measurementId: "G-9SZYCPMRNH"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
