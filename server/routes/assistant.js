const { Router } = require("express");
const mongoose = require("mongoose");
const protect = require("../middleware");
const { Trip, Conversation, Booking } = require("../models/Travel");
const { fail } = require("../services/inventory");
const router = Router();
router.use(protect);

async function ai(path, payload) {
  const { AI_URL, AI_INTERNAL_KEY } = process.env;
  if (!AI_URL || !AI_INTERNAL_KEY) throw fail(503, "Tripora AI is awaiting configuration.");
  let response;
  try {
    response = await fetch(new URL(path, AI_URL), {
      method: "POST", headers: { "Content-Type": "application/json", "X-Internal-Key": AI_INTERNAL_KEY },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw fail(503, "Tripora AI is temporarily unavailable.");
  }
  if (response.status === 422) throw fail(400, "Check trip preferences and try again.");
  if (!response.ok) throw fail(503, "Tripora AI is temporarily unavailable.");
  return response.json();
}
const owned = async (Model, id, owner) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw fail(404, "Record not found.");
  const record = await Model.findOne({ _id: id, owner });
  if (!record) throw fail(404, "Record not found.");
  return record;
};

router.post("/plan", async (req, res) => {
  const { preferences } = req.body ?? {};
  const itinerary = await ai("/plan", { preferences });
  const trip = await Trip.create({
    owner: req.user.id, destination: preferences.destination, startDate: preferences.start_date,
    itinerary: { preferences, ...itinerary },
  });
  res.status(201).json({ trip });
});
router.get("/trips/:id", async (req, res) => res.json({ trip: await owned(Trip, req.params.id, req.user.id) }));
router.post("/trips/:id/regenerate", async (req, res) => {
  const trip = await owned(Trip, req.params.id, req.user.id);
  const { day } = req.body ?? {};
  if (!Number.isInteger(day) || day < 1 || day > trip.itinerary.days.length) throw fail(400, "Choose a day in your itinerary.");
  const { preferences, ...existing_plan } = trip.itinerary;
  const result = await ai("/plan", { preferences, existing_plan, regenerate_day: day });
  const merged = await Trip.findOneAndUpdate({ _id: trip.id, owner: req.user.id },
    { $set: { [`itinerary.days.${day - 1}`]: result.days[day - 1] } }, { returnDocument: "after" });
  res.json({ trip: merged });
});
router.post("/trips/:id/revise", async (req, res) => {
  const trip = await owned(Trip, req.params.id, req.user.id);
  const { message } = req.body ?? {};
  if (typeof message !== "string" || !message.trim() || message.length > 2000) throw fail(400, "Enter a revision of up to 2,000 characters.");
  const { preferences, ...existing_plan } = trip.itinerary;
  const itinerary = await ai("/plan", { preferences, existing_plan, revision: message.trim() });
  const updated = await Trip.findOneAndUpdate({ _id: trip.id, owner: req.user.id, updatedAt: trip.updatedAt },
    { itinerary: { preferences, ...itinerary } }, { returnDocument: "after" });
  if (!updated) throw fail(409, "The itinerary changed. Open the latest version and try again.");
  res.json({ trip: updated });
});
router.get("/conversations", async (req, res) => res.json({
  items: await Conversation.find({ owner: req.user.id }).sort({ updatedAt: -1 }).limit(20),
}));
router.post("/chat", async (req, res) => {
  const { conversationId, message, tripId, bookingReference } = req.body ?? {};
  if (typeof message !== "string" || !message.trim() || message.length > 2000) throw fail(400, "Enter a message of up to 2,000 characters.");
  const conversation = conversationId
    ? await owned(Conversation, conversationId, req.user.id)
    : new Conversation({ owner: req.user.id });
  const trip = tripId ? await owned(Trip, tripId, req.user.id) : null;
  let bookingContext = null;
  if (bookingReference !== undefined && bookingReference !== null) {
    if (typeof bookingReference !== "string" || !/^TP-[a-f0-9-]{36}$/i.test(bookingReference)) {
      throw fail(404, "Booking not found.");
    }
    const booking = await Booking.findOne({ owner: req.user.id, reference: bookingReference.toUpperCase() }, "reference status");
    if (!booking) throw fail(404, "Booking not found.");
    bookingContext = { reference: booking.reference, status: booking.status };
  }
  const result = await ai("/chat", {
    booking_context: bookingContext,
    message: message.trim(),
    history: conversation.messages.slice(-12).map(({ role, content }) => ({ role, content })),
    trip_context: trip ? JSON.stringify(trip.itinerary).slice(0, 12000) : "",
  });
  conversation.messages = [...conversation.messages.slice(-48),
    { role: "user", content: message.trim() }, { role: "assistant", content: result.answer.slice(0, 16000) }];
  try {
    await conversation.save();
  } catch (error) {
    if (error.name === "VersionError") throw fail(409, "This conversation changed. Reload before sending again.");
    throw error;
  }
  res.json({ conversation });
});
module.exports = router;
