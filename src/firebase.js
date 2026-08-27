import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyDSzS2b0ciYJ_wLmGVP_EwvmF0owhhvQYM",
  authDomain: "tuttlesgames-3233e.firebaseapp.com",
  projectId: "tuttlesgames-3233e",
  messagingSenderId: "703283640816",
  appId: "1:703283640816:web:e9c4879600ba59f3ea8535"
};

// Exported because utils/auth/verificationCode.js needs it to reach the Cloud
// Functions in a specific region — getFunctions() defaults to us-central1 only
// when it is handed the app, and guessing the default is how a callable ends up
// pointed at a region nothing is deployed to.
export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
