const { Schema, model } = require("mongoose");
const text = (maxlength = 160) => ({ type: String, required: true, trim: true, maxlength });
const owner = { type: Schema.Types.ObjectId, ref: "User", required: true };
const options = { timestamps: true };
const types = ["flight", "train", "bus", "hotel"];

const destination = new Schema({
  slug: { ...text(80), unique: true, match: /^[a-z0-9-]+$/ },
  name: text(), region: text(), description: text(2000), bestTime: text(),
  attractions: [String], nearby: [String], dailyEstimate: { type: Number, min: 0, required: true },
}, options);
destination.index({ name: "text", region: "text", attractions: "text" });

const favourite = new Schema({ owner, destination: { type: Schema.Types.ObjectId, ref: "Destination", required: true } }, options);
favourite.index({ owner: 1, destination: 1 }, { unique: true });

const review = new Schema({
  owner, destination: { type: Schema.Types.ObjectId, ref: "Destination", required: true },
  rating: { type: Number, min: 1, max: 5, required: true },
  comment: text(1000),
}, options);
review.index({ destination: 1, owner: 1 }, { unique: true });
review.index({ destination: 1, updatedAt: -1 });

const notification = new Schema({
  owner, booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
  status: text(30), read: { type: Boolean, default: false },
}, options);
notification.index({ owner: 1, booking: 1, status: 1 }, { unique: true });
notification.index({ owner: 1, createdAt: -1 });

const trip = new Schema({
  owner, destination: text(), startDate: String,
  itinerary: { type: Schema.Types.Mixed, required: true },
}, options);
trip.index({ owner: 1, createdAt: -1 });

const turn = new Schema({ role: { type: String, enum: ["user", "assistant"] }, content: text(16000) }, { _id: false });
const conversation = new Schema({ owner, messages: [turn] }, { ...options, optimisticConcurrency: true });
conversation.index({ owner: 1, updatedAt: -1 });

const booking = new Schema({
  owner,
  reference: { ...text(), unique: true },
  requestId: text(60),
  category: { type: String, enum: types, required: true },
  offer: { type: Schema.Types.Mixed, required: true },
  travelers: [{ name: text(100), _id: false }],
  amount: { type: Number, min: 1, required: true },
  currency: { type: String, enum: ["INR"], default: "INR" },
  status: { type: String, enum: ["pending", "payment_pending", "confirmed", "failed", "cancelled", "refund_pending", "refunded"], default: "pending" },
  payment: {
    orderId: String, paymentId: String, refundId: String,
    status: { type: String, enum: ["creating", "open", "captured", "refund_pending", "refunded"] },
    lockedAt: Date, attemptedAt: Date,
  },
}, options);
booking.index({ owner: 1, requestId: 1 }, { unique: true });
booking.index({ owner: 1, createdAt: -1 });
booking.index({ "payment.paymentId": 1 }, { unique: true, sparse: true });

module.exports = {
  Destination: model("Destination", destination), Favourite: model("Favourite", favourite),
  Review: model("Review", review), Notification: model("Notification", notification),
  Trip: model("Trip", trip), Booking: model("Booking", booking), Conversation: model("Conversation", conversation), types,
};
