import { Schema, model } from "mongoose";
import { ConversationProps } from "../types";
import crypto from "crypto";

const ConversationSchema = new Schema<ConversationProps>({
    type: {
        type: String,
        enum: ["direct", "group"],
        required: true,
        index: true,
    },
    name: { type: String, index: true },
    description: { type: String, default: "" },
    participants: [
        {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
    ],
    admins: [
        {
            type: Schema.Types.ObjectId,
            ref: "User",
        },
    ],
    lastMessage: {
        type: Schema.Types.ObjectId,
        ref: "Message",
    },
    createdBy: {
        type: Schema.Types.ObjectId,
        ref: "User",
    },
    avatar: {
        type: String,
        default: "",
    },
    unreadCounts: [
        {
            userId: {
                type: Schema.Types.ObjectId,
                ref: "User",
                required: true,
            },
            count: {
                type: Number,
                default: 0,
            },
        },
    ],
    permissions: {
        sendMessages: { type: String, enum: ["all", "admins"], default: "all" },
        editInfo: { type: String, enum: ["all", "admins"], default: "admins" },
        addMembers: { type: String, enum: ["all", "admins"], default: "admins" },
    },
    inviteCode: { type: String, unique: true, sparse: true },
    disappearingSeconds: { type: Number, default: 0 },
    wallpaper: { type: String, default: "" },
    pinnedMessages: [
        {
            type: Schema.Types.ObjectId,
            ref: "Message",
        },
    ],
    pinnedBy: [
        {
            type: Schema.Types.ObjectId,
            ref: "User",
        },
    ],
    archivedBy: [
        {
            type: Schema.Types.ObjectId,
            ref: "User",
        },
    ],
    deletedFor: [
        {
            type: Schema.Types.ObjectId,
            ref: "User",
        },
    ],
    mutedBy: [
        {
            userId: {
                type: Schema.Types.ObjectId,
                ref: "User",
                required: true,
            },
            until: {
                type: Date,
                default: null,
            },
        },
    ],
    isEncrypted: {
        type: Boolean,
        default: false,
    },
    e2eeKeyVersion: {
        type: Number,
        default: 1,
    },
    encryptedKeys: [
        {
            userId: {
                type: Schema.Types.ObjectId,
                ref: "User",
                required: true,
            },
            encryptedKey: { type: String, required: true },
            nonce: { type: String, required: true },
            senderPublicKey: { type: String, required: true },
            keyVersion: { type: Number, default: 1 },
        },
    ],
    updatedAt: {
        type: Date,
        default: Date.now,
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

ConversationSchema.pre("save", function () {
    this.updatedAt = new Date();
    if (this.type === "group" && !this.inviteCode) {
        this.inviteCode = crypto.randomBytes(6).toString("hex");
    }
});

ConversationSchema.index({ participants: 1, updatedAt: -1 });
ConversationSchema.index({ name: "text", description: "text" });

export default model<ConversationProps>("Conversation", ConversationSchema);
