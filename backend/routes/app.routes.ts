import { Router } from "express";
import { authMiddleware, AuthRequest } from "../middleware/auth";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { searchAll, translateText } from "../controllers/search.controller";
import { getUserPreferences, updateUserPreferences } from "../controllers/preferences.controller";
import {
  acceptCallHttp,
  endCallHttp,
  generateAgoraToken,
  getCallHistory,
  getCallStatus,
  getPendingIncomingCall,
  rejectCallHttp,
} from "../controllers/call.controller";
import { syncContacts, updatePhoneNumber, findUserByPhone } from "../controllers/contact.controller";
import { deleteMyAccount } from "../controllers/auth.controller";
import {
  registerPushToken,
  unregisterPushToken,
  updateCallRingtone,
  updateNotificationPreference,
} from "../controllers/notification.controller";
import {
  getBatchPublicKeys,
  getConversationKeys,
  getE2EEKeyBackup,
  getUserPublicKey,
  publishE2EEKey,
  setConversationKeys,
  updateE2EEKeyBackup,
} from "../controllers/e2ee.controller";
import {
  getTrendingGifs,
  searchGifs,
} from "../controllers/giphy.controller";
import { transcribeAudio } from "../controllers/transcribe.controller";

const router = Router();

const userOrIpKey = (req: AuthRequest) => req.userId || ipKeyGenerator(req.ip || "127.0.0.1");

const searchLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
});

const callHistoryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
});

const callTokenLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, msg: "Too many call token requests. Please try again shortly." },
});

const translateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
});

const transcribeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, msg: "Too many transcription requests. Please try again later." },
});

const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, msg: "Too many contact lookup requests. Please slow down." },
});

const giphyLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 30,
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    msg: "Too many GIF requests. Please try again later.",
  },
});

const mutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, msg: "Too many requests. Please slow down." },
});

router.get("/search", authMiddleware, searchLimiter, searchAll);
router.post("/translate", authMiddleware, translateLimiter, translateText);
router.post("/transcribe", authMiddleware, transcribeLimiter, transcribeAudio);
router.get("/preferences", authMiddleware, getUserPreferences);
router.put("/preferences", authMiddleware, mutationLimiter, updateUserPreferences);

// ── Call routes ──
router.post("/call/token", authMiddleware, callTokenLimiter, generateAgoraToken);
router.get("/call/history", authMiddleware, callHistoryLimiter, getCallHistory);
router.get("/call/pending", authMiddleware, getPendingIncomingCall);
router.get("/call/:callId/status", authMiddleware, getCallStatus);
router.post("/call/:callId/accept", authMiddleware, acceptCallHttp);
router.post("/call/:callId/reject", authMiddleware, rejectCallHttp);
router.post("/call/:callId/end", authMiddleware, endCallHttp);

// ── Push notification routes ──
router.post("/user/push-token", authMiddleware, mutationLimiter, registerPushToken);
router.delete("/user/push-token", authMiddleware, mutationLimiter, unregisterPushToken);
router.put("/user/notifications", authMiddleware, mutationLimiter, updateNotificationPreference);
router.put("/user/call-ringtone", authMiddleware, mutationLimiter, updateCallRingtone);

// ── Contact & Phone routes ──
router.post("/contacts/sync", authMiddleware, contactLimiter, syncContacts);
router.post("/contacts/find", authMiddleware, contactLimiter, findUserByPhone);
router.put("/user/phone", authMiddleware, mutationLimiter, updatePhoneNumber);
router.delete("/users/me", authMiddleware, deleteMyAccount);
router.delete("/user/me", authMiddleware, deleteMyAccount);

// ── End-to-End Encryption (E2EE) Key Directory ──
router.put("/e2ee/keys", authMiddleware, mutationLimiter, publishE2EEKey);
router.get("/e2ee/backup", authMiddleware, getE2EEKeyBackup);
router.put("/e2ee/backup", authMiddleware, mutationLimiter, updateE2EEKeyBackup);
router.get("/e2ee/keys/:userId", authMiddleware, getUserPublicKey);
router.post("/e2ee/keys/batch", authMiddleware, mutationLimiter, getBatchPublicKeys);
router.get("/e2ee/conversations/:conversationId/keys", authMiddleware, getConversationKeys);
router.put("/e2ee/conversations/:conversationId/keys", authMiddleware, mutationLimiter, setConversationKeys);

// ── GIPHY routes ──
router.get("/giphy/trending", authMiddleware, giphyLimiter, getTrendingGifs);
router.get("/giphy/search", authMiddleware, giphyLimiter, searchGifs);

export default router;
