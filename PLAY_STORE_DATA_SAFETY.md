# Google Play Console — Data Safety & Permissions Reference (`com.bydrop.chat`)

> **App:** Bydrop (`com.bydrop.chat`, deep-link scheme `bydrop://`, v5.0.1)
> **Source of Truth:** Matched directly to the audited `frontend/` and `backend/` codebases (`User`, `Conversation`, `Message`, `Call`, `Story`, `Report`, `AppErrorReport`, `TranslationCache`, `frontend/app.json`, and third-party API integrations).

---

## 1. Play Console Data Safety Questionnaire (Top-Level Answers)

| Question | Answer | Evidence in Code |
|---|---|---|
| Does your app collect or share any of the required user data types? | **Yes** | Account profile, push tokens, encrypted chat records, media uploads, calls, and crash diagnostics. |
| Is all of the user data collected by your app encrypted in transit? | **Yes** | Production enforces `https://` / `wss://` (`frontend/constants/index.ts`, `frontend/plugins/withAndroidHardening.js` setting `android:usesCleartextTraffic="false"`), TLS on MongoDB (`backend/config/db.ts`), and HSTS in `backend/index.ts`. |
| Do you provide a way for users to request that their data is deleted? | **Yes** | In-app via **Settings → Delete Account** (`DELETE /api/users/me` in `backend/controllers/auth.controller.ts` & `frontend/app/(main)/settings.tsx`) plus email support (`arnavkhari.77@gmail.com`). |
| Can users request deletion of some or all data without deleting the account? | **Yes (Partial)** | Users can delete individual messages, clear/leave chats, remove avatars, delete saved/scheduled messages & stories, and sign out (revoking JWT + clearing push token). |
| Do you adhere to Google Play's Families Policy / Independent Security Review? | Declare **"No"** unless independently audited for MASA; app is 13+ (not child-directed). | `frontend/app/(legal)/privacyPolicy.tsx` specifies minimum age 13+. |

---

## 2. Data Types Collected & Handled

> **Important Note on "Shared" vs "Service Providers":** Under Google Play Data Safety rules, transferring data to **service providers / processors** solely to perform core app functionality (MongoDB Atlas, Cloudinary, Agora, Expo/FCM Push, Sentry, Google OAuth, GIPHY proxy) on the developer's behalf counts as **Collected**, not "Shared" (unless sold or used for third-party ads/analytics—which Bydrop does **not** do).

| Play Console Category | Data Type | Collected | Shared (Ad/3rd Party) | Processed Ephemerally? | Required vs Optional | Encryption & Purpose |
|---|---|---|---|---|---|---|
| **Personal info** | **Name** | Yes | No | No | Required | Account profile & display name (`User.name`). App functionality, Account management. |
| **Personal info** | **Email address** | Yes | No | No | Required | Account login, Google Sign-In, password reset, security alerts (`User.email`). |
| **Personal info** | **User IDs** | Yes | No | No | Required | Internal MongoDB `User._id`, optional `googleId`, E2EE public key identifier. App functionality. |
| **Personal info** | **Phone number** | Yes | No | Partial | Required | Required account identifier & friend discovery (`User.phoneNumber`). Address-book phone numbers sent during Contact Sync (`/api/contacts/sync`) are normalized ephemerally to match registered users and are not permanently stored. |
| **Messages** | **Other in-app messages** | Yes | No | No | Required for chat | Text, GIF metadata, scheduled messages, polls, checklists, locations, and story replies. **E2EE chats:** Encrypted client-side (`X25519` + `XSalsa20-Poly1305`) before upload (`content: ""`, `isEncrypted: true`, `e2ee` ciphertext). **Non-E2EE / Stories:** Stored over TLS in MongoDB. |
| **Photos and videos** | **Photos** | Yes | No | No | Optional | Profile/group avatars, chat images (encrypted client-side in E2EE chats before Cloudinary upload), stories, and optional bug report screenshots (`AppErrorReport.screenshotUrl`). |
| **Photos and videos** | **Videos** | Yes | No | No | Optional | Shared chat videos (encrypted client-side in E2EE chats) and Stories stored on Cloudinary over HTTPS. |
| **Audio** | **Voice or sound recordings** | Yes | No | No | Optional | Recorded voice messages (encrypted client-side in E2EE chats before Cloudinary upload). Optional transcription (`/api/transcribe`) is strictly blocked for E2EE voice notes and runs only on user tap for non-E2EE audio. |
| **Audio** | **Music / Other audio files** | Yes | No | No | Optional | Audio files explicitly picked by the user from device storage to send in chat. |
| **Files and docs** | **Files and docs** | Yes | No | No | Optional | Documents picked by user; encrypted client-side in E2EE chats before Cloudinary upload. |
| **Contacts** | **Contacts** | Yes | No | **Yes** | Optional | User-triggered Contact Sync (`expo-contacts` → `POST /api/contacts/sync`) matches phone numbers against registered accounts; address book is not persisted server-side. |
| **App activity** | **App interactions** | Yes | No | No | Required/Optional | Reactions, typing status, read receipts, call logs (`Call`), abuse reports (`Report`), story viewers (`Story.viewers`). App functionality & Safety/Moderation. |
| **App activity** | **In-app search history** | Ephemeral | No | **Yes** | Optional | GIPHY GIF search queries are proxied through `/api/giphy/search` with user identity stripped and are not tied to account profiles or persisted in MongoDB. |
| **App info and performance** | **Crash logs** | Yes | No | No | Required | Sentry SDK & `/api/reports/error` (`AppErrorReport`) crash stack traces. Scrubbed of tokens, passwords, keys, emails, phones, and message content (`beforeSend` & `logger.ts`). |
| **App info and performance** | **Diagnostics** | Yes | No | No | Required | Device OS, device model, app version, sanitized breadcrumbs (`AppErrorReport.deviceInfo`). |
| **Device or other IDs** | **Device or other IDs** | Yes | No | No | Required | Expo/FCM push notification token (`User.fcmToken` / `pushToken`) used solely to deliver alerts. |

### What to Declare as NOT Collected
- Financial info (payment cards, bank accounts, purchase history)
- Health & fitness
- Web browsing history
- Background / passive device location (Note: users may *optionally* attach a one-time map pin inside an E2EE chat message, encrypted client-side inside `Other in-app messages`)
- SMS or call-log history from the OS dialer

---

## 3. Account & Data Deletion Mechanism (Play Console Verification)

- **In-App Path:** `Settings` → `Delete Account` (`DELETE /api/users/me` in `backend/controllers/auth.controller.ts` & `frontend/app/(main)/settings.tsx`).
- **What `DELETE /api/users/me` Deletes/Revokes Immediately:**
  1. Removes `SavedMessage`, `ScheduledMessage`, and `Story` documents owned by the user.
  2. Clears `email`, `phone`, `avatar`, `fcmToken`, `googleId`, `e2eePublicKey`, `e2eeEncryptedPrivateKey`, `e2eeKeyVersion`, `passwordResetTokenHash`, and `passwordResetExpiresAt` on the `User` record, marks `isDeleted: true`, and increments `tokenVersion` (immediately invalidating all active JWTs across REST and Socket.IO).
  3. Disconnects active sockets and clears local `SecureStore` / `AsyncStorage` credentials on the device.
- **Note for Play Console URL Field:** If your Google Play Store listing asks for an external web account-deletion link in addition to the in-app path, ensure your website privacy/deletion route directs users to either in-app **Settings → Delete Account** or emailing `arnavkhari.77@gmail.com`.

---

## 4. Android Permissions Justification (`frontend/app.json`)

Every permission declared under `expo.android.permissions` in `frontend/app.json` is listed below with its user-facing justification for Play Store review:

| Android Permission | Feature Using It | Play Store Review Justification |
|---|---|---|
| `CAMERA` | In-chat camera, Story Studio, QR Code friend/safety-number scanner, Agora video calls | Capture photos/videos inside chats and stories, scan Bydrop user/safety QR codes, and stream camera video during user-initiated video calls. |
| `RECORD_AUDIO` | Voice notes & Agora voice/video calls | Record push-to-talk voice messages in chats and capture microphone audio during real-time voice/video calls. |
| `MODIFY_AUDIO_SETTINGS` | Agora voice/video calls | Switch audio output cleanly between earpiece, speakerphone, and headset during active calls. |
| `BLUETOOTH` / `BLUETOOTH_CONNECT` | Agora voice/video calls | Route call audio to connected Bluetooth headsets/earbuds during active calls on Android 12+. |
| `READ_PHONE_STATE` | Agora RTC / call audio focus | Detect incoming cellular phone calls so Bydrop can pause/mute VoIP audio cleanly without audio conflict. |
| `READ_MEDIA_IMAGES` | Chat image picker, Story Studio, Profile/Group avatar, Bug Report screenshot | Allow the user to pick images from their gallery to send in chats/stories or attach to support reports. |
| `READ_MEDIA_VIDEO` | Chat video picker & Story Studio | Allow the user to pick video files from their gallery to share in chats or stories. |
| `READ_MEDIA_AUDIO` | Chat audio attachment picker | Allow the user to pick audio files from device storage to send as chat attachments. |
| `READ_CONTACTS` | Friend discovery (`Sync Contacts`) | Optional opt-in contact matching so users can find friends already registered on Bydrop. |
| `POST_NOTIFICATIONS` | Incoming message, call, and story alerts | Deliver encrypted push alerts for new messages and incoming calls on Android 13+. |
| `USE_FULL_SCREEN_INTENT` | Incoming voice/video call screen | Display a full-screen incoming call alert when the phone is locked so the user can answer or decline real-time calls (`callService.ts`). *(Note: Google Play restricts `USE_FULL_SCREEN_INTENT` on Android 14+ to calling/alarm apps — declare core VoIP calling use case in Play Console App Content).* |
| `FOREGROUND_SERVICE` | Active background calling & media playback | Keep active voice/video call audio and media playback alive when the user switches apps or locks the screen. |
| `FOREGROUND_SERVICE_PHONE_CALL` | Active VoIP calls | Required on Android 14+ to maintain an active Agora voice/video call as a `phoneCall` foreground service. |
| `FOREGROUND_SERVICE_MEDIA_PLAYBACK` | Voice-note / call ringtone playback | Required on Android 14+ for foreground audio playback (long voice notes / ringback). |
| `VIBRATE` | Notifications & haptic feedback | Vibrate on incoming calls, messages, and in-app haptic interactions. |
| `WAKE_LOCK` | Active calls & push wakeups | Keep CPU/proximity screen awake appropriately during active voice/video calls and incoming call ring delivery. |
| `RECEIVE_BOOT_COMPLETED` | Notification / scheduled alarm restoration | Re-register push notification listeners after device reboot (`expo-notifications`). |

---

## 5. Third-Party SDKs & Infrastructure Processors

| Service / SDK | Purpose | Data Sent | Safeguards Applied in Codebase |
|---|---|---|---|
| **MongoDB Atlas** | Primary database | Account profile, E2EE public keys, encrypted message ciphertext, call/report metadata | TLS enforced in production/SRV URIs (`backend/config/db.ts`); projection `.select()` hides password hashes and reset token hashes. |
| **Cloudinary** | Media & blob hosting | Encrypted E2EE media blobs (chats/voice/files/GIFs), plus HTTPS non-E2EE avatars, stories, and bug screenshots | Strict MIME + magic-byte validation (`cloudinary.service.ts`), 10 MB size cap, HTTPS URL enforcement, per-user upload rate limits. |
| **Agora.io RTC SDK** | Real-time voice & video calls | Ephemeral user UID (`0`/hash), channel ID, encrypted audio/video stream (`AES-128-GCM2`) | Token generation (`POST /api/call/token`) strictly requires conversation membership + non-blocked status + non-deleted account, 900s TTL, rate limited (15/15m). |
| **GIPHY API** | GIF search & trending picker | Search query string & pagination limit (via backend proxy `/api/giphy/*`) | `GIPHY_API_KEY` stays strictly server-side; user account IDs are not forwarded to GIPHY; non-E2EE GIF URLs validated to HTTPS `*.giphy.com` only; rate-limited & cached. |
| **Google OAuth 2.0** | Optional "Continue with Google" | OAuth ID token verified server-side | Token audience verified against configured Google Client IDs before issuing session JWT. |
| **Expo Push Service / FCM** | Mobile push notifications | Expo/FCM push token + generic alert payload | E2EE messages send generic `"Sent an encrypted message"` preview (`pushNotificationService.ts`) — zero plaintext body or GIPHY query in push notifications. |
| **Sentry (`@sentry/react-native`)** | Crash & error reporting | Sanitized error stack traces, device OS/version, anonymized user ID | `beforeSend` and `setSentryUser` scrub emails, usernames, tokens, passwords, private keys, and URLs (`frontend/services/errorReporter.ts`). |
| **MyMemory Translation API** | Optional on-demand message translation | Single message text explicitly selected by the user + target language | User-initiated only; rate-limited (`20 / 15m`), URL/HTML sanitized. |
| **Google Gemini / Optional STT** | Optional voice-note transcription | Audio file from **non-E2EE** voice message only when tapped by verified chat member | Strictly blocked if message is E2EE (`isEncrypted` / `e2ee`), requires `messageId` + conversation membership (`transcribe.controller.ts`), rate-limited (`10 / 15m`). |

---

## 6. Store Submission Readiness (Google Play Store & PhonePe / Indus Appstore)

### Build Profiles (`frontend/eas.json`)
- **Google Play Store (AAB):** `eas build --platform android --profile production` (targets **Android 16 / API 36**, R8 minification & resource shrinking, `allowBackup=false`, `usesCleartextTraffic=false`, `network_security_config.xml`, `version: 5.0.1`, `versionCode: 13`).
- **PhonePe Appstore / Indus Appstore (Signed Store APK):** `eas build --platform android --profile indus-apk` (produces a release-signed `.apk` with identical package name `com.bydrop.chat` and production keystore so users can update seamlessly).

### Pre-Submission Checklist
- [x] `android.package` (`com.bydrop.chat`), `version` (`5.0.1`), `versionCode` (`13`) synced across `app.json`, `package.json`, and `about.tsx`
- [x] Android 16 (`compileSdkVersion: 36`, `targetSdkVersion: 36`) enforced in `plugins/withAndroidHardening.js`
- [x] HTTPS-only enforcement via `network_security_config.xml` + `usesCleartextTraffic="false"` + `allowBackup="false"`
- [x] In-app **Delete Account** (`Settings -> Delete Account` -> `DELETE /api/users/me`)
- [x] In-app **Block User** and **Report Content / Bug** flows (UGC safety compliance)
- [x] In-app **Privacy Policy** updated with India **IT Act 2000 & DPDP Act 2023** disclosures & Grievance Officer contact
- [x] Android App Links `intentFilters` & iOS `associatedDomains` declared for `bydrop.app` / `www.bydrop.app`
- [ ] **Action Required (External):** Upload `google-services.json` (Firebase FCM), host `/.well-known/assetlinks.json` and `/.well-known/apple-app-site-association` on `bydrop.app`, host public Privacy Policy & Account Deletion web URLs, and upload `512x512` icon + store screenshots (plus localized descriptions for PhonePe Appstore's 12 Indian languages).
- [ ] **Action Required (Server `.env`):** Configure `RESEND_API_KEY` or `PASSWORD_RESET_WEBHOOK_URL` for password-reset emails, `ALLOWED_ORIGINS` (HTTPS), `GOOGLE_CLIENT_ID`/`GOOGLE_ANDROID_CLIENT_ID`/`GOOGLE_IOS_CLIENT_ID`, and `AGORA_APP_ID`/`AGORA_APP_CERTIFICATE`.
- [ ] **Action Required (Play Console):** Complete Photo/Video picker justification if retaining `READ_MEDIA_IMAGES`/`READ_MEDIA_VIDEO`, and declare core VoIP calling use case for `USE_FULL_SCREEN_INTENT` & `FOREGROUND_SERVICE_PHONE_CALL`.
