import React from "react";
import LegalDocumentView, {
    LegalHighlight,
    LegalSection,
    SUPPORT_EMAIL,
} from "../../components/LegalDocumentView";

const SECURITY_HIGHLIGHTS: LegalHighlight[] = [
    {
        icon: "lock",
        label: "Messages & Media",
        value: "End-to-End Encrypted",
    },
    {
        icon: "key",
        label: "Key Exchange",
        value: "X25519 + XSalsa20",
    },
    {
        icon: "shield",
        label: "Calls & Vault",
        value: "AES-GCM2 + PIN",
    },
    {
        icon: "check-circle",
        label: "Store Compliance",
        value: "Play & App Store",
    },
];

const SECURITY_SECTIONS: LegalSection[] = [
    {
        title: "End-to-End Encryption (E2EE)",
        paragraphs: [
            "Bydrop protects your private and group conversations with true client-side End-to-End Encryption:",
        ],
        bullets: [
            "On-Device Key Generation: Each user generates an X25519 identity key pair locally on their device. Your private key never leaves your device in plaintext.",
            "Authenticated Message Encryption: Text messages, GIF metadata, scheduled messages, locations, and rich payloads are encrypted on-device with per-conversation 256-bit keys using XSalsa20-Poly1305 before leaving your phone.",
            "Encrypted Media & Voice Notes: Photos, documents, encrypted GIFs, and voice messages are encrypted locally with unique per-file keys before upload; only the encrypted ciphertext is stored on media servers.",
            "Zero-Knowledge Push Alerts: Push notifications do not include plaintext message previews—only generic encrypted message alerts.",
            "Safety Number Verification: Open any contact's profile to inspect and verify the 60-digit Safety Number computed from both users' public keys.",
        ],
    },
    {
        title: "Encryption & Transport Security",
        paragraphs: [
            "In addition to end-to-end encryption, all network traffic is protected in transit:",
        ],
        bullets: [
            "API requests between the Bydrop mobile app and backend servers are transmitted over encrypted HTTPS / TLS connections.",
            "Real-time messaging, presence updates, and call signaling operate over secure Socket.IO (WSS) transport.",
            "Audio and video calling media streams use per-call AES-128-GCM2 media encryption over Agora's real-time infrastructure with token-based channel authorization.",
        ],
    },
    {
        title: "Account & Authentication Protection",
        paragraphs: [
            "Bydrop uses industry-standard authentication flows to safeguard access to your account:",
        ],
        bullets: [
            "Passwords are salted and hashed with bcrypt (cost factor 12) before storage and never stored in plaintext. Password resets use single-use, cryptographically random tokens expiring in 15 minutes.",
            "Authenticated sessions use signed HS256 JSON Web Tokens (JWT) with a 30-day expiration, server-side signature verification, and immediate tokenVersion revocation upon logout, password change, password reset, or account deletion.",
            "Google Sign-In (In Development): Optional Google Sign-In is currently in development and disabled in this release. When enabled, it will rely on OAuth 2.0 authentication without exposing your Google password to Bydrop.",
        ],
    },
    {
        title: "On-Device Privacy & Security Controls",
        paragraphs: [
            "Bydrop includes built-in security tools inside Settings so you can protect sensitive chats on your phone:",
        ],
        bullets: [
            "Hardware-Backed Local Storage: JWTs, E2EE private keys, and salted PIN hashes are stored in hardware-backed SecureStore rather than plaintext storage.",
            "Secret Chat Vault & App Lock: Protect the app or hidden Vault chats behind a salted 4-digit PIN with persistent brute-force lockout; View-Once media automatically hides when the app moves to the background.",
            "Granular OS Permissions: Inspect live Camera, Microphone, Photos, Contacts, and Notification status at any time and toggle access off whenever you want.",
            "Quick Log Out & Revocation: Signing out immediately revokes your server session token, clears your local token and push token, and disconnects your active socket.",
        ],
    },
    {
        title: "Google Play & Apple App Store Data Safety",
        paragraphs: [
            "In alignment with Google Play's Data Safety and Apple App Store Privacy standards, here is how Bydrop handles your data:",
        ],
        bullets: [
            "End-to-End Encrypted Content: Yes — Messages, voice notes, and shared media are encrypted on-device (X25519 + XSalsa20-Poly1305); voice/video calls use per-call AES-128-GCM2 Agora media encryption.",
            "Data Encrypted in Transit: Yes — all network traffic uses HTTPS / TLS and WSS.",
            "Data Deletion Request Available: Yes — users can permanently delete their account and data from Settings → Delete Account or via email.",
            "Third-Party Advertising / Data Brokers: None — Bydrop does not sell your personal information or serve third-party ad trackers.",
            "Minimal Diagnostic Telemetry: Crash logs are collected only to resolve software defects and improve reliability.",
        ],
    },
    {
        title: "Your Security Best Practices",
        bullets: [
            "Use a strong, unique password (8+ characters recommended) for your Bydrop account.",
            "Enable Secret Chat Vault PIN and device screen lock if you share your phone.",
            "Keep Bydrop updated to the latest version from Google Play to receive security and stability fixes.",
        ],
    },
    {
        title: "Reporting Security Vulnerabilities",
        paragraphs: [
            "If you discover a potential security issue, unauthorized access concern, or suspicious behavior in Bydrop, please notify us immediately at " +
                SUPPORT_EMAIL +
                " with steps to reproduce so we can investigate promptly.",
        ],
    },
];

export default function SecurityScreen() {
    return (
        <LegalDocumentView
            badgeLabel="SECURITY & DATA SAFETY"
            title="Security & Trust"
            subtitle="How Bydrop safeguards your account, messages, permissions, and Google Play Data Safety."
            lastUpdated="November 25, 2026"
            highlights={SECURITY_HIGHLIGHTS}
            sections={SECURITY_SECTIONS}
            relatedLink={{
                title: "Read Privacy Policy",
                subtitle: "Full details on data collection, permissions, and your rights",
                route: "/(legal)/privacyPolicy",
            }}
            contactSubject="Bydrop Security Inquiry"
            contactDescription="Found a vulnerability or have a security question? Reach out directly to the Bydrop developer."
        />
    );
}
