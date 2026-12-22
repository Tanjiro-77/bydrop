import dotenv from 'dotenv';
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { Server as SocketIOServer, Socket } from 'socket.io';
import { registerUserEvents } from "./useEvents";
import { registerChatEvents } from "./chatEvents";
import { registerGroupEvents } from "./groupEvents";
import { registerCallEvents, handleUserDisconnectCalls, clearDisconnectTimersForUser } from "./callEvents";
import { registerAppEvents } from "./appEvents";
import { registerE2EEEvents } from "./e2eeEvents";
import Conversation from "../modals/Conversation";
import User from "../modals/User";
import Call from "../modals/Call";
import { setIO, userRoom } from "./io";
import { sanitizeLastSeen } from "../utils/permissions";
import { verifyUserSessionActive } from "../middleware/auth";
import { getAllowedOrigins } from "../config/env";
import { hasDangerousKeys } from "../utils/sanitize";

dotenv.config();

export function intializeSocket(server: any): SocketIOServer {
    const origins = getAllowedOrigins();
    const isProd = process.env.NODE_ENV === "production";
    const allowedOriginSetting: any = origins.length > 0 && !origins.includes("*")
        ? (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
              if (!origin || origins.includes(origin)) {
                  cb(null, true);
              } else {
                  cb(new Error("CORS origin not allowed"), false);
              }
          }
        : isProd
        ? false
        : "*";

    const io = new SocketIOServer(server, {
        cors: { origin: allowedOriginSetting },
        pingTimeout: 20000,
        pingInterval: 25000,
        maxHttpBufferSize: 1e7,
        connectTimeout: 45000,
    });
    setIO(io);

    // Clear stale online flags & abandoned calls left behind by an unclean shutdown
    if (mongoose.connection.readyState === 1) {
        const now = new Date();
        User.updateMany({ isOnline: true }, { isOnline: false, lastSeen: now }).catch(() => {});
        Call.updateMany(
            { status: { $in: ["ringing", "connecting", "connected"] } },
            { status: "failed", endedAt: now }
        ).catch(() => {});
    }

    io.use((socket: Socket, next) => {
        const token = socket.handshake?.auth?.token;
        if (!token) {
            return next(new Error("Authentication error: no token provided"));
        }

        const secret = process.env.JWT_SECRET;
        if (!secret) {
            return next(new Error("Authentication error: server misconfigured"));
        }

        jwt.verify(token, secret, { algorithms: ["HS256"] }, async (err: any, decoded: any) => {
            if (err || !decoded?.user?.id) {
                return next(new Error("Authentication error: invalid or expired token"));
            }
            const tokenVersion =
                typeof decoded.tokenVersion === "number"
                    ? decoded.tokenVersion
                    : typeof decoded.user.tokenVersion === "number"
                    ? decoded.user.tokenVersion
                    : 0;
            try {
                const check = await verifyUserSessionActive(decoded.user.id, tokenVersion);
                if (!check.ok) {
                    return next(new Error(`Authentication error: ${check.msg}`));
                }
            } catch {
                return next(new Error("Authentication error: session check failed"));
            }
            let userData = decoded.user;
            socket.data = { ...userData, userId: userData.id, tokenVersion };
            next();
        });
    });

    io.on('connection', async (socket: Socket) => {
        const userId = socket.data.userId;
        console.log(`User connected: ${userId}`);

        socket.join(userRoom(userId));
        clearDisconnectTimersForUser(userId);

        // Reject any Socket.IO payload containing MongoDB '$' operators or prototype-pollution keys
        socket.use((packet, next) => {
            const eventName = packet[0];
            const args = packet.slice(1);
            if (args.some((arg) => hasDangerousKeys(arg))) {
                const errEvent =
                    eventName === "newMessage"
                        ? "messageAck"
                        : eventName === "call:invite"
                        ? "call:failed"
                        : String(eventName);
                socket.emit(errEvent, { success: false, msg: "Invalid payload parameters" });
                return;
            }
            next();
        });

        registerUserEvents(io, socket);
        registerChatEvents(io, socket);
        registerGroupEvents(io, socket);
        registerCallEvents(io, socket);
        registerAppEvents(io, socket);
        registerE2EEEvents(io, socket);

        try {
            const [me, conversations] = await Promise.all([
                User.findByIdAndUpdate(
                    userId,
                    { isOnline: true, lastSeen: null },
                    { new: true }
                ).select("privacy isOnline lastSeen blockedUsers").lean(),
                Conversation.find({ participants: userId }).select("_id type participants").lean(),
            ]);

            socket.data.privacy = me?.privacy || {};
            const myBlocked = new Set(((me as any)?.blockedUsers || []).map((id: any) => id.toString()));

            conversations.forEach(conversation => {
                socket.join(conversation._id.toString());
            });

            if (me) {
                const visibility = me.privacy?.lastSeen || "everyone";
                conversations.forEach(conversation => {
                    const isContact = conversation.type === "direct";
                    if (isContact) {
                        const otherId = (conversation.participants || []).map((p: any) => p.toString()).find((id: string) => id !== userId);
                        if (otherId && myBlocked.has(otherId)) return;
                    }
                    const status = sanitizeLastSeen("broadcast", me, isContact);
                    if (!status.hidden) {
                        socket.to(conversation._id.toString()).emit("userStatus", {
                            userId,
                            isOnline: visibility === "nobody" ? false : true,
                            lastSeen: null,
                        });
                    }
                });
            }

        } catch (error: any) {
            console.log("Error initializing user session:", error);
        }

        // Re-deliver any still-ringing incoming call that arrived while this user was reconnecting
        try {
            const pendingCall: any = await Call.findOne({
                calleeId: userId,
                status: "ringing",
                createdAt: { $gte: new Date(Date.now() - 65_000) },
            })
                .populate("callerId", "name avatar")
                .sort({ createdAt: -1 })
                .lean();

            if (pendingCall) {
                const callerDoc = pendingCall.callerId as any;
                socket.emit("call:incoming", {
                    callId: pendingCall._id.toString(),
                    conversationId: pendingCall.conversationId.toString(),
                    kind: pendingCall.kind,
                    caller: {
                        id: callerDoc?._id ? callerDoc._id.toString() : pendingCall.callerId.toString(),
                        name: callerDoc?.name || "Someone",
                        avatar: callerDoc?.avatar || "",
                    },
                    calleeId: userId,
                    ...(pendingCall.e2eeMediaKey && pendingCall.e2eeMediaSalt
                        ? {
                              e2eeMediaKey: pendingCall.e2eeMediaKey,
                              e2eeMediaSalt: pendingCall.e2eeMediaSalt,
                          }
                        : {}),
                });
            }
        } catch (callErr) {
            console.log("Error checking pending calls on connect:", callErr);
        }

        socket.on('disconnect', async () => {
            console.log(`user disconnected: ${userId}`);

            // Clean up any pending or ongoing calls for this user
            handleUserDisconnectCalls(io, userId).catch((err) => {
                console.error("Error handling user disconnect calls:", err);
            });

            // Only mark offline if user has no remaining connected sockets
            let hasOtherSocket = false;
            for (const s of io.sockets.sockets.values()) {
                if (s.id !== socket.id && s.data.userId === userId) {
                    hasOtherSocket = true;
                    break;
                }
            }
            if (hasOtherSocket) {
                return;
            }

            const lastSeen = new Date();

            try {
                const updated = await User.findByIdAndUpdate(
                    userId,
                    { isOnline: false, lastSeen },
                    { new: true }
                ).select("privacy blockedUsers").lean();

                const visibility = updated?.privacy?.lastSeen || "everyone";
                if (visibility === "nobody") return;
                const myBlocked = new Set(((updated as any)?.blockedUsers || []).map((id: any) => id.toString()));

                const conversations = await Conversation.find({
                    participants: userId
                }).select("_id type participants").lean();

                conversations.forEach(conversation => {
                    if (visibility === "contacts" && conversation.type !== "direct") return;
                    if (conversation.type === "direct") {
                        const otherId = (conversation.participants || []).map((p: any) => p.toString()).find((id: string) => id !== userId);
                        if (otherId && myBlocked.has(otherId)) return;
                    }
                    socket.to(conversation._id.toString()).emit("userStatus", {
                        userId,
                        isOnline: false,
                        lastSeen: lastSeen.toISOString(),
                    });
                });

            } catch (error) {
                console.log("Error updating offline status:", error);
            }
        });
    });

    return io;
}
