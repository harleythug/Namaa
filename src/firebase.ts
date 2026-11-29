import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyAzom6Czdau1Klf1p_5UFLEbjDSZ30ZUaQ',
  authDomain: 'namma-shulahx.firebaseapp.com',
  projectId: 'namma-shulahx',
  storageBucket: 'namma-shulahx.firebasestorage.app',
  messagingSenderId: '934360963793',
  appId: '1:934360963793:web:a46da0e7ac8a007d54c3f0',
};

export const firebaseApp = initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const db = getFirestore(firebaseApp);

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
