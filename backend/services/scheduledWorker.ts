import ScheduledMessage from "../modals/ScheduledMessage";
import { createAndBroadcastMessage } from "./messageService";
import { getIO, userRoom } from "../socket/io";

let started = false;
let isRunning = false;
let intervalHandle: NodeJS.Timeout | null = null;
const MAX_RETRY_COUNT = 3;

export function stopScheduledMessageWorker() {
    if (intervalHandle) {
        clearInterval(intervalHandle);
        intervalHandle = null;
    }
    started = false;
}

export function startScheduledMessageWorker() {
    if (started) return;
    started = true;

    const reclaimStale = async () => {
        try {
            const cutoff = new Date(Date.now() - 5 * 60 * 1000);
            // Fail items that already exceeded max retries or already got a sentMessageId (prevents duplicate sends)
            await ScheduledMessage.updateMany(
                { status: "processing", updatedAt: { $lte: cutoff }, sentMessageId: { $exists: true, $ne: null } },
                { $set: { status: "sent" } }
            );
            await ScheduledMessage.updateMany(
                { status: "processing", updatedAt: { $lte: cutoff }, retryCount: { $gte: MAX_RETRY_COUNT } },
                { $set: { status: "failed", error: "Exceeded maximum delivery retries" } }
            );
            await ScheduledMessage.updateMany(
                { status: "processing", updatedAt: { $lte: cutoff } },
                { $set: { status: "pending" }, $inc: { retryCount: 1 } }
            );
        } catch (err) {
            console.error("Error reclaiming stale scheduled messages:", err);
        }
    };

    const tick = async () => {
        if (isRunning) return;
        isRunning = true;
        try {
            await reclaimStale();
            const due = await ScheduledMessage.find({
                status: "pending",
                sendAt: { $lte: new Date() },
            })
                .sort({ sendAt: 1 })
                .limit(25);

            for (const item of due) {
                // Atomically claim the message to prevent duplicate processing
                const lockedItem = await ScheduledMessage.findOneAndUpdate(
                    { _id: item._id, status: "pending" },
                    { $set: { status: "processing" }, $inc: { retryCount: 1 } },
                    { new: true }
                );

                if (!lockedItem) continue;

                let payload: any;
                try {
                    payload = await createAndBroadcastMessage({
                        conversationId: lockedItem.conversationId.toString(),
                        senderId: lockedItem.senderId.toString(),
                        content: lockedItem.content,
                        type: lockedItem.type || "text",
                        attachement: lockedItem.attachement,
                        attachmentMeta: lockedItem.attachmentMeta,
                        location: lockedItem.location,
                        voiceUrl: lockedItem.voiceUrl,
                        voiceDuration: lockedItem.voiceDuration ?? undefined,
                        isEncrypted: lockedItem.isEncrypted,
                        skipRateLimit: true,
                        e2ee:
                            lockedItem.isEncrypted && lockedItem.e2ee?.iv && lockedItem.e2ee?.ciphertext
                                ? {
                                      v: Number(lockedItem.e2ee.v || 1),
                                      alg: String(lockedItem.e2ee.alg || "x25519-xsalsa20poly1305"),
                                      iv: String(lockedItem.e2ee.iv),
                                      ciphertext: String(lockedItem.e2ee.ciphertext),
                                      keyVersion: typeof lockedItem.e2ee.keyVersion === "number" ? lockedItem.e2ee.keyVersion : 1,
                                  }
                                : null,
                    });
                } catch (error: any) {
                    lockedItem.status = "failed";
                    lockedItem.error = error.message || "Failed to send";
                    await lockedItem.save().catch(() => {});
                    continue;
                }

                try {
                    await ScheduledMessage.findByIdAndUpdate(lockedItem._id, {
                        $set: { status: "sent", sentMessageId: payload.id },
                    });
                    try {
                        getIO().to(userRoom(lockedItem.senderId.toString())).emit("scheduledMessageSent", {
                            id: lockedItem._id.toString(),
                            conversationId: lockedItem.conversationId.toString(),
                            sentMessageId: payload.id,
                        });
                    } catch {
                        // IO may not be initialized in unit test contexts
                    }
                } catch (saveErr) {
                    console.error("Failed to mark scheduled message sent:", saveErr);
                }
            }
        } catch (error) {
            console.log("scheduled worker error:", error);
        } finally {
            isRunning = false;
        }
    };

    tick();
    intervalHandle = setInterval(tick, 15_000);
}
