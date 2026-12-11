const { Router } = require("express");
const protect = require("../middleware");
const User = require("../models/User");
const { Booking, Destination } = require("../models/Travel");
const { fail } = require("../services/inventory");
const router = Router();
router.use(protect, protect.admin);
const paging = req => ({ skip: (Math.min(1000, Math.max(1, parseInt(req.query.page, 10) || 1)) - 1) * 20, limit: 20 });
router.get("/overview", async (req, res) => {
  const [users, destinations, bookings] = await Promise.all([
    User.countDocuments(), Destination.countDocuments(),
    Booking.aggregate([{ $group: { _id: { status: "$status", category: "$category" }, count: { $sum: 1 }, amount: { $sum: "$amount" } } }]),
  ]);
  res.json({ users, destinations, bookings, confirmedTestAmount: bookings.filter(row => row._id.status === "confirmed").reduce((sum, row) => sum + row.amount, 0) });
});
router.get("/users", async (req, res) => res.json({ items: await User.find({}, "name email role createdAt", paging(req)).sort({ createdAt: -1 }) }));
router.post("/users/:id/revoke-sessions", async (req, res) => {
  if (req.params.id === req.user.id) throw fail(400, "Use Log out to revoke your own sessions.");
  const result = await User.updateOne({ _id: req.params.id, role: { $ne: "admin" } }, { $inc: { sessionVersion: 1 } });
  if (!result.matchedCount) throw fail(404, "Traveller account not found.");
  res.sendStatus(204);
});
router.get("/bookings", async (req, res) => res.json({ items: await Booking.find({}, "reference category status amount createdAt", paging(req)).sort({ createdAt: -1 }) }));
router.put("/destinations/:slug", async (req, res) => {
  const { name, region, description, bestTime, attractions, nearby, dailyEstimate } = req.body ?? {};
  if (!/^[a-z0-9-]{1,80}$/.test(req.params.slug) ||
      ![name, region, description, bestTime].every(value => typeof value === "string" && value.trim()) ||
      ![attractions, nearby].every(value => Array.isArray(value) && value.length <= 30 && value.every(item => typeof item === "string" && item.length <= 160)) ||
      typeof dailyEstimate !== "number" || !Number.isFinite(dailyEstimate) || dailyEstimate < 0) {
    throw fail(400, "Enter valid destination information.");
  }
  const destination = await Destination.findOneAndUpdate({ slug: req.params.slug }, {
    $set: { name, region, description, bestTime, attractions, nearby, dailyEstimate },
  }, { upsert: true, returnDocument: "after", runValidators: true });
  res.json({ destination });
});
module.exports = router;
