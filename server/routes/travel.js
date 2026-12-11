const { randomUUID } = require("node:crypto");
const { Router } = require("express");
const protect = require("../middleware");
const { Destination, Favourite, Trip, Booking, Review, Notification } = require("../models/Travel");
const { search, providerMode, issueQuote, readQuote, fail, today } = require("../services/inventory");

const router = Router();
const limit = 20;
const page = query => Math.min(1000, Math.max(1, Number.parseInt(query.page, 10) || 1));
const paging = req => ({ skip: (page(req.query) - 1) * limit, limit });
router.get("/destinations", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const region = typeof req.query.region === "string" ? req.query.region.slice(0, 100) : "";
  const filter = { ...(q && { $text: { $search: q } }), ...(region && { region }) };
  res.json({ items: await Destination.find(filter, null, paging(req)).sort({ name: 1 }), page: page(req.query) });
});
router.get("/destinations/:slug", async (req, res) => {
  const destination = await Destination.findOne({ slug: req.params.slug });
  if (!destination) throw fail(404, "Destination not found.");
  res.json({ destination });
});
router.get("/destinations/:slug/reviews", async (req, res) => {
  const destination = await Destination.findOne({ slug: req.params.slug }).select("_id");
  if (!destination) throw fail(404, "Destination not found.");
  res.json({ items: await Review.find({ destination: destination.id }, "rating comment updatedAt", paging(req)).sort({ updatedAt: -1 }) });
});
router.post("/search/:category", (req, res) => {
  res.json({ mode: providerMode, items: search(req.params.category, req.body).map(offer => ({ ...offer, quote: issueQuote(offer) })) });
});

router.use(protect);
router.put("/destinations/:slug/review", async (req, res) => {
  const { rating, comment } = req.body ?? {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || typeof comment !== "string" || !comment.trim() || comment.trim().length > 1000) {
    throw fail(400, "Enter a rating from 1 to 5 and a review of up to 1,000 characters.");
  }
  const destination = await Destination.findOne({ slug: req.params.slug }).select("_id");
  if (!destination) throw fail(404, "Destination not found.");
  await Review.updateOne({ owner: req.user.id, destination: destination.id }, { rating, comment: comment.trim() }, { upsert: true, runValidators: true });
  res.sendStatus(204);
});
router.get("/notifications", async (req, res) => res.json({
  items: await Notification.find({ owner: req.user.id }, "status read createdAt", paging(req))
    .sort({ createdAt: -1 }).populate("booking", "reference"),
}));
router.patch("/notifications/:id", async (req, res) => {
  const entry = await Notification.findOneAndUpdate({ _id: req.params.id, owner: req.user.id }, { read: true });
  if (!entry) throw fail(404, "Notification not found.");
  res.sendStatus(204);
});
router.get("/favourites", async (req, res) => res.json({
  items: await Favourite.find({ owner: req.user.id }, null, paging(req)).populate("destination"),
}));
router.put("/favourites/:id", async (req, res) => {
  if (!(await Destination.exists({ _id: req.params.id }))) throw fail(404, "Destination not found.");
  await Favourite.updateOne({ owner: req.user.id, destination: req.params.id }, {}, { upsert: true });
  res.sendStatus(204);
});
router.delete("/favourites/:id", async (req, res) => {
  await Favourite.deleteOne({ owner: req.user.id, destination: req.params.id });
  res.sendStatus(204);
});
router.get("/trips", async (req, res) => res.json({
  items: await Trip.find({ owner: req.user.id }, null, paging(req)).sort({ createdAt: -1 }),
}));
router.get("/bookings", async (req, res) => res.json({
  items: await Booking.find({ owner: req.user.id }, null, paging(req)).sort({ createdAt: -1 }),
}));
router.post("/bookings", async (req, res) => {
  const { quote, travelers, confirmed, requestId } = req.body ?? {};
  if (confirmed !== true || typeof requestId !== "string" || !/^[a-f0-9-]{36}$/i.test(requestId)) {
    throw fail(400, "Confirm the selected offer before creating a booking.");
  }
  const filter = { owner: req.user.id, requestId };
  const existing = await Booking.findOne(filter);
  if (existing) return res.json({ booking: existing });
  const offer = readQuote(quote);
  if (offer.start < today()) throw fail(409, "The travel date has passed. Search again.");
  if (!Array.isArray(travelers) || travelers.length !== offer.people
      || travelers.some(name => typeof name !== "string" || !name.trim() || name.trim().length > 100)) {
    throw fail(400, "Enter a name for each traveller or guest.");
  }
  const booking = await Booking.findOneAndUpdate(filter, { $setOnInsert: {
    reference: `TP-${randomUUID().toUpperCase()}`,
    category: offer.category, offer, amount: offer.amount,
    travelers: travelers.map(name => ({ name: name.trim() })),
  } }, { upsert: true, returnDocument: "after", runValidators: true });
  res.status(201).json({ booking });
});
router.get("/bookings/:reference", async (req, res) => {
  const booking = await Booking.findOne({ owner: req.user.id, reference: req.params.reference });
  if (!booking) throw fail(404, "Booking not found.");
  res.json({ booking });
});
router.get("/bookings/:reference/confirmation", async (req, res) => {
  const booking = await Booking.findOne({ owner: req.user.id, reference: req.params.reference, status: "confirmed" });
  if (!booking) throw fail(404, "Confirmed booking not found.");
  res.json({ confirmation: [
    "TRIPORA DEMO BOOKING CONFIRMATION", "Sandbox reservation. No valid travel ticket.",
    booking.reference, booking.offer.label, booking.offer.destination, booking.offer.start,
    ...booking.travelers.map(person => person.name),
    `INR ${(booking.amount / 100).toFixed(2)}`,
  ].join("\n") });
});

module.exports = router;
