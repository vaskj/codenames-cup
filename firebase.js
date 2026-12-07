// firebase.js — connects the website to your Firebase project.
// Every other file imports Firebase things from here, so this is the only file
// you need to change when you set up Firebase.

// ===== STEP 1: paste your own config here =====
// Firebase console -> Project settings (gear icon) -> "Your apps" -> Web app -> SDK setup -> Config
const firebaseConfig = {
  apiKey: "AIzaSyDcgRptNRaFZJ2YEejDJzo3kbNIkKLRq6M",
  authDomain: "codenames-cup.firebaseapp.com",
  projectId: "codenames-cup",
  storageBucket: "codenames-cup.firebasestorage.app",
  messagingSenderId: "391296155093",
  appId: "1:391296155093:web:7145b5b849c335b11d915c",
};

// ===== STEP 2: the Google account that is allowed to use admin.html =====
// (the same email must also be in firestore.rules)
export const ADMIN_EMAIL = "vasikyx@gmail.com";

// ----- you don't need to change anything below this line -----
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

// The Firebase functions the other files use
export { doc, collection, onSnapshot, addDoc, setDoc, updateDoc, deleteDoc, writeBatch } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
export { GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

// true once you pasted a real config above
export const configured = !firebaseConfig.apiKey.startsWith("PASTE");

const app = configured ? initializeApp(firebaseConfig) : null;
export const db = configured ? getFirestore(app) : null;     // the database
export const auth = configured ? getAuth(app) : null;        // the admin login
