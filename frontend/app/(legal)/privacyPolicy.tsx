import React from "react";
import LegalDocumentView, {
    LegalHighlight,
    LegalSection,
    SUPPORT_EMAIL,
} from "../../components/LegalDocumentView";

const PRIVACY_HIGHLIGHTS: LegalHighlight[] = [
    {
        icon: "shield",
        label: "Data Selling",
        value: "Never Sold",
    },
    {
        icon: "lock",
        label: "Encryption",
        value: "End-to-End (E2EE)",
    },
    {
        icon: "eye-slash",
        label: "Permissions",
        value: "Optional Only",
    },
    {
        icon: "trash",
        label: "Account Control",
        value: "Delete Anytime",
    },
];

const PRIVACY_SECTIONS: LegalSection[] = [
    {
        title: "Overview & Scope",
        paragraphs: [
            "This Privacy Policy explains how Bydrop (package com.bydrop.chat), developed by Arnav, collects, uses, stores, and protects your information when you use the Bydrop mobile application and related services.",
            "By creating an account or signing in to Bydrop, you acknowledge the data practices described below.",
        ],
    },
    {
        title: "Information You Provide",
        paragraphs: [
            "We collect only the account and communication details needed to operate a real-time messaging and calling app:",
        ],
        bullets: [
            "Account & Profile Data: Full name, email address, password (stored as a secure hash on our servers), phone number, and optional profile avatar.",
            "Google Sign-In Data (In Development): Google Sign-In is currently in development and not enabled in this release. When enabled in a future update, if you choose Continue with Google, we will receive your Google name, email address, profile photo, and Google account identifier to sign you in.",
            "E2EE Messages & Media: Chat messages (including text, rich payloads, locations, GIFs, and scheduled messages), voice notes, photos, and documents in E2EE chats are end-to-end encrypted on your device before transmission, so our servers only relay and store encrypted ciphertext. Push notifications deliver generic alerts without exposing plaintext message content or GIPHY search queries.",
            "Stories: Status updates and Story media you share are stored over HTTPS/Cloudinary and shared only according to your Story privacy settings (they expire automatically and are not end-to-end encrypted).",
            "Support & Bug Reports: Screenshots, descriptions, and optional contact details you submit when reporting an issue.",
        ],
    },
    {
        title: "Device Permissions & How We Use Them",
        paragraphs: [
            "All sensitive Android and iOS permissions in Bydrop are optional and requested only when you enable or use the corresponding feature. You can revoke any permission anytime in your device Settings or inside Bydrop Settings:",
        ],
        bullets: [
            "Camera: Capture photos/videos for chats and stories, scan QR codes, and join video calls.",
            "Microphone: Record voice messages and speak during voice or video calls.",
            "Photos & Media Library: Select images, videos, and custom avatars from your gallery, or save shared media.",
            "Contacts: Optionally normalize phonebook numbers over TLS to match friends already registered on Bydrop (your raw address book is not stored permanently on our servers).",
            "Notifications: Deliver real-time alerts for incoming messages, calls, and story updates.",
            "Phone State & Audio Settings: Manage audio routing (speakerphone, earpiece, Bluetooth) and handle call states cleanly during active voice or video calls.",
        ],
    },
    {
        title: "Automatically Collected Diagnostics",
        paragraphs: [
            "To keep Bydrop reliable and fix crashes quickly, we collect limited technical diagnostics:",
        ],
        bullets: [
            "Device model, operating system name/version, and Bydrop app version.",
            "Crash stack traces and unhandled error telemetry (via Sentry and our diagnostic API, automatically scrubbed of tokens, passwords, message content, keys, emails, and phone numbers) to diagnose bugs.",
            "Push notification tokens so alerts reach your device.",
        ],
    },
    {
        title: "Third-Party Services We Rely On",
        paragraphs: [
            "Bydrop does not sell or rent your personal data to advertisers or data brokers. We share only the minimum data required with trusted infrastructure providers that power app features:",
        ],
        bullets: [
            "MongoDB Atlas & Backend Hosting: Stores user profiles, conversations, E2EE public keys, encrypted message ciphertext, and call logs.",
            "Socket.IO: Delivers real-time chat events, typing indicators, and call signaling over TLS/WSS.",
            "Cloudinary: Hosts profile avatars, group icons, stories, bug report screenshots, and encrypted or shared chat media blobs over HTTPS.",
            "Agora RTC: Powers real-time voice and video calling sessions using short-lived scoped tokens and per-call AES-128-GCM2 media encryption.",
            "Expo Notifications (and Planned Google OAuth): Handles push notification delivery; optional Google OAuth Sign-In is currently in development and not active in this release.",
            "GIPHY API (Server Proxy): Fetches trending and searched GIF previews when you open the GIF picker without forwarding your Bydrop account identity.",
            "Optional Translation & Audio Transcription: If you explicitly tap Translate on a message (MyMemory API) or Transcribe on a non-E2EE voice note (Google Gemini / STT), only that specific text or non-E2EE audio clip is processed.",
            "Sentry: Captures PII-scrubbed crash diagnostics and app performance error reports.",
        ],
    },
    {
        title: "Data Retention & Account Deletion",
        paragraphs: [
            "We retain your account and message history while your account remains active. You have full control over your data:",
        ],
        bullets: [
            "You can sign out, clear local storage cache, or update your profile details directly inside the app.",
            "You can permanently delete your account and personal profile data in-app via Settings → Delete Account (or by emailing " + SUPPORT_EMAIL + "), which immediately revokes active sessions, clears push tokens and encryption keys, deletes your saved messages, scheduled messages, and stories, and removes your profile PII.",
        ],
    },
    {
        title: "India Privacy Rights (IT Act 2000 & DPDP Act 2023)",
        paragraphs: [
            "For users in India, Bydrop processes digital personal data in accordance with the Information Technology Act, 2000 and the Digital Personal Data Protection (DPDP) Act, 2023:",
        ],
        bullets: [
            "Consent & Withdrawal: Optional permissions (Camera, Microphone, Contacts, Photos, Notifications) can be withdrawn anytime in Device Settings or Bydrop Settings.",
            "Right to Access, Correction & Erasure: You can update your profile in-app, export your preferences JSON from Settings, or permanently erase your account via Settings → Delete Account.",
            "Grievance Redressal Officer: Contact " + SUPPORT_EMAIL + " with subject 'Bydrop Grievance / DPDP Request' for privacy complaints, data access, or erasure requests.",
        ],
    },
    {
        title: "Children's Privacy",
        paragraphs: [
            "Bydrop is not intended for children under the age of 13 (or the minimum digital consent age in your jurisdiction). We do not knowingly collect personal information from children under 13. If you believe a child has provided personal data, please contact us so we can delete it promptly.",
        ],
    },
    {
        title: "Policy Updates",
        paragraphs: [
            "We may update this Privacy Policy as Bydrop evolves or as Google Play requirements change. When updates occur, the Effective date at the top of this page will be revised.",
        ],
    },
];

export default function PrivacyPolicyScreen() {
    return (
        <LegalDocumentView
            badgeLabel="PLAY & PHONEPE APPSTORE PRIVACY"
            title="Privacy Policy"
            subtitle="Clear explanation of what data Bydrop collects, why we need it, and how you control it."
            lastUpdated="December 21, 2026"
            highlights={PRIVACY_HIGHLIGHTS}
            sections={PRIVACY_SECTIONS}
            relatedLink={{
                title: "View Security & Data Safety",
                subtitle: "Encryption, Secret Chat Vault, and Play Store safety practices",
                route: "/(legal)/security",
            }}
            contactSubject="Bydrop Privacy & Data Deletion Request"
            contactDescription="Contact the developer to ask privacy questions, request a copy of your data, or permanently delete your Bydrop account."
        />
    );
}
