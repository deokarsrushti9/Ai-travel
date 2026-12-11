const express = require("express");
const protect = require("../middleware");
const User = require("../models/User");
const auth = require("../controllers/authController");

const router = express.Router();
router.post("/register", auth.registerUser);
router.post("/login", auth.loginUser);
router.post("/forgot-password", auth.forgotPassword);
router.post("/reset-password", auth.resetPassword);
router.get("/me", protect, (req, res) => res.json({ user: auth.profile(req.user) }));
router.patch("/me", protect, async (req, res) => {
  if (!auth.validName(req.body?.name)) return res.status(400).json({ message: "Enter a name of up to 100 characters." });
  req.user.name = req.body.name.trim();
  await req.user.save();
  res.json({ user: auth.profile(req.user) });
});
router.post("/logout", protect, async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $inc: { sessionVersion: 1 } });
  res.status(204).end();
});
module.exports = router;
