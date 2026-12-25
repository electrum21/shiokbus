import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, reauthenticateWithPopup, deleteUser, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import { getFirestore, doc, getDoc, getDocs, setDoc, deleteDoc, onSnapshot, collection } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

// ── FIREBASE CONFIG ──
const firebaseConfig = {
    apiKey: "AIzaSyBkGVV3gU9j6x32xjgZ-eyB5oaJz1wajZs",
    authDomain: "shiokbus.firebaseapp.com",
    projectId: "shiokbus",
    storageBucket: "shiokbus.firebasestorage.app",
    messagingSenderId: "626804206073",
    appId: "1:626804206073:web:7340d05ab8e0b332703528",
    measurementId: "G-XH58G4RZQ6"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

let currentUser = null;
let unsubFavs = null;

// Expose to global scope
window._fbAuth = auth;
window._fbDb = db;
window._fbProvider = provider;
window._fbSignInWithPopup = signInWithPopup;
window._fbSignOut = signOut;
window._fbDoc = doc;
window._fbGetDoc = getDoc;
window._fbSetDoc = setDoc;
window._fbDeleteDoc = deleteDoc;
window._fbOnSnapshot = onSnapshot;
window._fbCollection = collection;

// Auth state listener
onAuthStateChanged(auth, user => {
    currentUser = user;
    window._currentUser = user;
    updateNewsUi(); // the News page opens or locks
    if (user) {
        const authBtn = document.getElementById('auth-btn');
        const img = document.createElement('img');
        if (user.photoURL) img.src = user.photoURL;
        img.style.cssText = 'width:28px;height:28px;border-radius:50%';
        const nameEl = document.createElement('span');
        nameEl.className = 'auth-name';
        nameEl.textContent = (user.displayName || user.email || '').split(' ')[0];
        authBtn.replaceChildren(img, nameEl);
        document.getElementById('auth-btn').title = 'Settings';
        window.renderSettingsAccount && window.renderSettingsAccount();
        // Load UI preferences (theme/default tab) from Firestore
        window.loadUiPreferences && window.loadUiPreferences();
        startPinSync(user.uid); // My Buses
        // Load alert banner preference
        window.renderSettingsAlerts && window.renderSettingsAlerts();
        // Subscribe to favourites
        if (unsubFavs) unsubFavs();
        // Load fav order from Firestore first, then subscribe
        loadFavOrder().then(() => {
        unsubFavs = onSnapshot(collection(db, 'users', user.uid, 'favourites'), snap => {
            window._favs = {};
            snap.forEach(d => { window._favs[d.id] = d.data(); });
            window.renderFavourites && window.renderFavourites();
            window.updateFavButtons && window.updateFavButtons();
            if (currentTab === 'news') renderNews(); // favourites come first there
        }, e => logError('syncing favourites', e));
        });
    } else {
        document.getElementById('auth-btn').innerHTML = '<i class="fa-solid fa-user"></i><span class="auth-name">Sign In</span>';
        document.getElementById('auth-btn').title = 'Settings';
        window.renderSettingsAccount && window.renderSettingsAccount();
        window._favs = {};
        pinsSignedOut();
        FAV_ORDER = { service: [], stop: [], plan: [] };
        if (unsubFavs) { unsubFavs(); unsubFavs = null; }
        window.updateFavButtons && window.updateFavButtons();
        window.renderFavourites && window.renderFavourites(); // shows the sign-in prompt
    }
});

window.authAction = async () => {
    if (window._currentUser) {
        document.getElementById('signout-modal').style.display = 'flex';
    } else {
        try {
        await signInWithPopup(auth, provider);
        } catch(e) {
        console.error('Sign-in error:', e);
        const msg = {
            'auth/configuration-not-found': 'Firebase not configured. Check your config keys.',
            'auth/unauthorized-domain': 'This domain is not authorised in Firebase Console → Authentication → Authorised domains.',
            'auth/popup-blocked': 'Popup was blocked by your browser. Please allow popups for this site.',
            'auth/popup-closed-by-user': 'Sign-in cancelled.',
            'auth/invalid-api-key': 'Invalid API key — check your Firebase config.',
            'auth/network-request-failed': 'Network error. Check your internet connection.',
        }[e.code] || `Error: ${escapeHtml(e.code || e.message)}`;
        toast('<i class="fa-solid fa-triangle-exclamation"></i> ' + msg, 5000);
        }
    }
};

// Deletes everything kept for the signed-in user, then the account itself. Google is asked first: it refuses to delete
// an account that signed in long ago, and it makes sure that this is the owner.
window.deleteAccount = async () => {
    const user = auth.currentUser;
    await reauthenticateWithPopup(user, provider).catch(e => { throw { code: e.code, message: e.message, nothingDeleted: true }; });
    if (unsubFavs) { unsubFavs(); unsubFavs = null; }
    forgetPins(); // or this device would send them back
    const [favs, prefs] = await Promise.all(['favourites', 'preferences'].map(c => getDocs(collection(db, 'users', user.uid, c))));
    // Other devices that are open take over an empty list first, for the same reason
    if (prefs.docs.some(d => d.id === 'ui')) await setDoc(doc(db, 'users', user.uid, 'preferences', 'ui'), { pins: [] });
    await Promise.all([...favs.docs, ...prefs.docs].map(d => deleteDoc(d.ref)));
    await deleteUser(user);
};

window.toggleFav = async (key, data) => {
    if (!window._currentUser) { toast('Sign in to save favourites'); return; }
    const ref = doc(db, 'users', window._currentUser.uid, 'favourites', key);
    const saved = window._favs?.[key]; // read now: the entry is gone once it has been removed
    try {
        if (saved) {
            await deleteDoc(ref);
            toast(`Removed ${favTitle(saved)} from Favourites`);
        } else {
            await setDoc(ref, data);
            toast(`<i class="fa-solid fa-star"></i> Added ${favTitle(data)} to Favourites`);
        }
        return true;
    } catch (e) {
        logError('updating favourites', e);
        toast('Could not update favourites. Please try again.');
        return false;
    }
};