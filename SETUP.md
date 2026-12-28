# Brotherhood'S — Setup & Deployment Guide

This guide walks through configuring Firebase, bootstrapping your first real Super Admin, deploying security rules, and shipping versioned Android APKs via GitHub Actions.

## 1. Firebase Configuration
Brotherhood'S enforces a **strict zero mock data policy**. It loads credentials automatically from `firebase-applet-config.json` (in AI Studio) or from `.env` (`VITE_FIREBASE_*` variables for standalone / APK builds).

### Enable Required Firebase Services
In your [Firebase Console](https://console.firebase.google.com/):
1. **Authentication → Sign-in method**:
   - Enable **Google** (pre-enabled in AI Studio).
   - Enable **Email/Password** (required for mobile-number & email registration/login).
2. **Cloud Firestore**:
   - Already provisioned in AI Studio with named database ID in `firebase-applet-config.json`.
   - Security rules live in `/firestore.rules`.
3. **Firebase Storage**:
   - Enable Storage in Firebase Console (used for profile photos, payment screenshots, vouchers, gallery, and group chat images/voice notes).
   - Deploy `/storage.rules` (update the database name inside `storage.rules` if using a named Firestore database).

## 2. First-Time Super Admin Bootstrap
1. Open the app and sign in (via Google or Email/Password).
2. On the Home screen, tap **Activate Super Admin** on the bootstrap banner.
3. Fill in your real Name, Mobile Number, Blood Group, Organization Name (EN/BN), Est. Year, and Monthly Installment Fee.
4. Submitting atomically initializes:
   - `app_config/bootstrap` (locks future bootstrap attempts)
   - `admins/{uid}` (`super_admin`)
   - `settings/organization` & `settings/counters`
   - `groups/brotherhoods-official` (Official Group Chat)
5. Inside **Admin Panel → Payment Gateways**, enter your real bKash, Nagad, Rocket, Bank Transfer, and Cash instructions.

## 3. Member Auto-Join Official Group Flow
When any applicant registers, they start with `status: "pending"`, `role: "applicant"`.
In **Admin Panel → Members → Pending Applications**, assigning a designation and clicking **Approve & Auto-Join Group** executes an atomic Firestore transaction that:
- Issues the next sequential Member ID (`BH-YYYY-NNN`)
- Activates the account and updates `public_members/{uid}`
- Adds the user's UID to `groups/brotherhoods-official/members/{uid}`
- Posts a welcome announcement inside the Official Group Chat
- Sends a personal approval notification

## 4. Capacitor Android APK Pipeline (GitHub Actions)
The repo includes `capacitor.config.json` and `.github/workflows/release-apk.yml`.

### Required GitHub Repository Secrets
Add these under **GitHub Repo → Settings → Secrets and variables → Actions**:
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_FIRESTORE_DATABASE_ID`
- `ANDROID_KEYSTORE_BASE64` (base64-encoded `.jks`/`.keystore` file)
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

### Shipping a New Release
1. Increment `APP_VERSION_NAME` and `APP_VERSION_CODE` in `src/config/appVersion.ts`.
2. Push a Git tag (e.g., `git tag v1.0.1 && git push --tags`) or run the **Build & Release Android APK** workflow manually.
3. Copy the published GitHub Release direct APK URL.
4. In the app, go to **Admin Panel → APK (Release Manager)** and publish `versionName`, `versionCode`, `apkDownloadUrl`, and bilingual release notes to Firestore `app_config/latest_release`.
5. All users immediately see the in-app **Update Available** modal on next launch (or via **Profile → Check for Updates**).
