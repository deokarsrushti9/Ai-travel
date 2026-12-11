const { Router } = require("express");
const { Booking, Notification } = require("../models/Travel");
const { fail, today } = require("../services/inventory");
const { gateway, keys, validSignature } = require("../services/razorpay");
const protect = require("../middleware");
const router = Router();
const lockAge = 60_000;

function recordStatus(booking, status) {
  return Notification.updateOne({ owner: booking.owner, booking: booking.id, status }, { $setOnInsert: { read: false } }, { upsert: true });
}

async function recoverOrder(receipt, attemptedAt) {
  const from = Math.floor(attemptedAt.getTime() / 1000) - 60;
  for (let skip = 0; skip < 500; skip += 100) {
    const { items } = await gateway(`orders?from=${from}&count=100&skip=${skip}`);
    const found = items.find(item => item.receipt === receipt);
    if (found) return found;
    if (items.length < 100) return null;
  }
  throw fail(503, "Order recovery needs operator review. Check the payment dashboard before creating another order.");
}

router.use("/:reference", protect, async (req, res, next) => {
  req.booking = await Booking.findOne({ owner: req.user.id, reference: req.params.reference });
  if (!req.booking) throw fail(404, "Booking not found.");
  next();
});
router.post("/:reference/order", async (req, res) => {
  if (req.body?.confirmed !== true) throw fail(400, "Confirm the test payment to continue.");
  const { id: keyId } = keys();
  const { booking } = req;
  if (!["pending", "payment_pending"].includes(booking.status)) throw fail(409, "This booking cannot be paid.");
  if (booking.payment.orderId) return res.json({ keyId, orderId: booking.payment.orderId, amount: booking.amount });
  const temporary = await Booking.findOneAndUpdate({
    _id: booking.id, status: "pending", "payment.orderId": { $exists: false },
    $or: [{ "payment.lockedAt": { $exists: false } }, { "payment.lockedAt": { $lt: new Date(Date.now() - lockAge) } }],
  }, { $set: { "payment.status": "creating", "payment.lockedAt": new Date(), "payment.attemptedAt": booking.payment.attemptedAt ?? new Date() } }, { returnDocument: "after" });
  if (!temporary) throw fail(409, "Checkout is already being prepared. Refresh and try again.");
  // Reconcile a request that reached Razorpay before the local write completed.
  const receipt = booking.reference.slice(0, 40);
  const previousOrder = booking.payment.attemptedAt ? await recoverOrder(receipt, booking.payment.attemptedAt) : null;
  const order = previousOrder
    ?? await gateway("orders", { amount: booking.amount, currency: "INR", receipt });
  if (!order.id || order.amount !== booking.amount || order.currency !== "INR") throw fail(503, "The payment order could not be verified.");
  const saved = await Booking.updateOne({ _id: booking.id, status: "pending", "payment.lockedAt": temporary.payment.lockedAt }, {
    $set: { status: "payment_pending", "payment.orderId": order.id, "payment.status": "open" },
    $unset: { "payment.lockedAt": 1 },
  });
  if (!saved.modifiedCount) throw fail(409, "The checkout state changed. Reload the booking.");
  res.json({ keyId, orderId: order.id, amount: booking.amount });
});

router.post("/:reference/verify", async (req, res) => {
  const { booking } = req;
  const { razorpay_payment_id: id, razorpay_signature: signature } = req.body ?? {};
  const orderId = booking.payment.orderId;
  if (!orderId || typeof id !== "string" || !/^pay_[a-z0-9]+$/i.test(id)
      || !validSignature(orderId, id, signature, keys().secret)) throw fail(400, "Payment signature could not be verified.");
  if (booking.status === "confirmed" && booking.payment.paymentId === id) {
    await recordStatus(booking, "confirmed");
    return res.json({ booking });
  }
  if (booking.status !== "payment_pending") throw fail(409, "Booking is not awaiting payment.");
  const payment = await gateway(`payments/${id}`);
  await confirm(booking, payment);
  res.json({ booking: await Booking.findById(booking.id) });
});

async function confirm(booking, payment) {
  if (payment.status !== "captured" || payment.order_id !== booking.payment.orderId
      || payment.amount !== booking.amount || payment.currency !== booking.currency
      || typeof payment.id !== "string") throw fail(409, "Test payment capture is not verified yet.");
  const saved = await Booking.updateOne({ _id: booking.id, status: "payment_pending" }, {
    $set: { status: "confirmed", "payment.paymentId": payment.id, "payment.status": "captured" },
  });
  if (saved.modifiedCount) await recordStatus(booking, "confirmed");
}

router.post("/:reference/reconcile", async (req, res) => {
  const { booking } = req;
  if (booking.status === "payment_pending" && booking.payment.orderId) {
    const { items } = await gateway(`orders/${booking.payment.orderId}/payments`);
    const payment = items.find(item => item.status === "captured");
    if (payment) await confirm(booking, payment);
  }
  if (booking.status === "refund_pending") await refund(booking);
  if (["confirmed", "refunded", "cancelled"].includes(booking.status)) await recordStatus(booking, booking.status);
  res.json({ booking: await Booking.findById(booking.id) });
});

async function refund(booking) {
  const { paymentId, refundId } = booking.payment;
  const locked = await Booking.findOneAndUpdate({
    _id: booking.id, status: "refund_pending",
    $or: [{ "payment.lockedAt": { $exists: false } }, { "payment.lockedAt": { $lt: new Date(Date.now() - lockAge) } }],
  }, { $set: { "payment.lockedAt": new Date() } }, { returnDocument: "after" });
  if (!locked) throw fail(409, "A refund check is already in progress.");
  const receipt = booking.reference.slice(0, 40);
  const refundPath = `payments/${paymentId}/refunds`;
  const current = refundId ? await gateway(`refunds/${refundId}`) : (await gateway(refundPath)).items.find(item => item.receipt === receipt);
  const item = current || await gateway(`payments/${paymentId}/refund`, { amount: booking.amount, receipt });
  const refunded = item.status === "processed" && item.payment_id === paymentId && item.amount === booking.amount;
  await Booking.updateOne({ _id: booking.id, "payment.lockedAt": locked.payment.lockedAt }, {
    $set: { status: refunded ? "refunded" : "refund_pending", "payment.refundId": item.id, "payment.status": refunded ? "refunded" : "refund_pending" },
    $unset: { "payment.lockedAt": 1 },
  });
  if (refunded) await recordStatus(booking, "refunded");
  if (item.status === "failed") throw fail(503, "The gateway reported a failed refund. Contact support with your booking reference.");
}

router.post("/:reference/cancel", async (req, res) => {
  const { booking } = req;
  if (req.body?.confirmed !== true || booking.offer.start <= today()) {
    throw fail(409, "Confirm cancellation before the travel date.");
  }
  if (booking.status === "pending") {
    const result = await Booking.updateOne({ _id: booking.id, status: "pending", "payment.status": { $ne: "creating" } }, { status: "cancelled" });
    if (!result.modifiedCount) throw fail(409, "Checkout already started. Refresh this booking.");
    await recordStatus(booking, "cancelled");
  } else if (booking.status === "confirmed") {
    const result = await Booking.updateOne({ _id: booking.id, status: "confirmed" }, {
      $set: { status: "refund_pending", "payment.status": "refund_pending" },
    });
    if (!result.modifiedCount) throw fail(409, "Cancellation already started.");
    await refund(booking);
  } else {
    throw fail(409, "This booking is not eligible for cancellation.");
  }
  res.json({ booking: await Booking.findById(booking.id) });
});

module.exports = router;
