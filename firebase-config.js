// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyCgfgU8PkkXBh7piyM9zSofkRk7sv839mQ",
  authDomain: "vasana-shops.firebaseapp.com",
  projectId: "vasana-shops",
  storageBucket: "vasana-shops.firebasestorage.app",
  messagingSenderId: "692738550626",
  appId: "1:692738550626:web:b37167582785e929a89a3b",
  measurementId: "G-9SZYCPMRNH"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
