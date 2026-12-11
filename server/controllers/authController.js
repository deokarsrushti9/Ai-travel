const { createHash, randomBytes } = require("node:crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");

const emailOf = value => typeof value === "string" ? value.trim().toLowerCase() : "";
const validEmail = value => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validPassword = value => typeof value === "string" && value.length >= 8 && Buffer.byteLength(value) <= 72;
const validName = value => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 100;
const digest = value => createHash("sha256").update(value).digest("hex");
const profile = user => ({ id: user._id, name: user.name, email: user.email, role: user.role });
const session = user => ({
  user: profile(user),
  token: jwt.sign({ id: user._id, version: user.sessionVersion ?? 0 }, process.env.JWT_SECRET, { expiresIn: "1d" }),
});

async function registerUser(req, res) {
  const { name, password } = req.body ?? {};
  const email = emailOf(req.body?.email);
  if (!validName(name) || !validEmail(email) || !validPassword(password)) {
    return res.status(400).json({ message: "Enter a name, valid email and a password of at least 8 characters and at most 72 bytes." });
  }
  const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, 12) });
  res.status(201).json(session(user));
}

async function loginUser(req, res) {
  const { password } = req.body ?? {};
  const email = emailOf(req.body?.email);
  if (!validEmail(email) || typeof password !== "string" || Buffer.byteLength(password) > 4096) {
    return res.status(400).json({ message: "Email and password are required." });
  }
  const user = await User.findOne({ email }).select("+passwordHash +sessionVersion");
  const hash = user?.passwordHash || "$2b$12$LQv3c1yqBWVHxkd0T9sG1O3Mh3bQ4qLp7DGdwVl4JB.OhDZA7V2X6";
  if (!(await bcrypt.compare(password, hash)) || !user?.passwordHash) {
    return res.status(401).json({ message: "Invalid email or password." });
  }
  res.json(session(user));
}

async function forgotPassword(req, res) {
  const email = emailOf(req.body?.email);
  if (!validEmail(email)) return res.status(400).json({ message: "Enter a valid email address." });
  const { RESEND_API_KEY, RESET_FROM, CLIENT_ORIGIN } = process.env;
  if (!RESEND_API_KEY || !RESET_FROM || !CLIENT_ORIGIN) {
    return res.status(503).json({ message: "Password reset email is unavailable." });
  }
  const token = randomBytes(32).toString("hex");
  const resetHash = digest(token);
  const user = await User.findOneAndUpdate({ email }, { resetHash, resetExpires: new Date(Date.now() + 30 * 60_000) });
  if (user) {
    const link = new URL("/reset-password", CLIENT_ORIGIN);
    link.hash = token;
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: RESET_FROM, to: [email], subject: "Reset your Tripora password", text: `Reset your Tripora password within 30 minutes: ${link}` }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error("Email delivery rejected");
    } catch {
      console.error("Password reset delivery failed");
      await User.updateOne({ _id: user._id, resetHash }, { $unset: { resetHash: 1, resetExpires: 1 } });
    }
  }
  res.json({ message: "If the account exists, a reset link will be sent." });
}

async function resetPassword(req, res) {
  const { token, password } = req.body ?? {};
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || !validPassword(password)) {
    return res.status(400).json({ message: "Enter a valid reset token and a password of at least 8 characters." });
  }
  const result = await User.updateOne({ resetHash: digest(token), resetExpires: { $gt: new Date() } }, {
    $set: { passwordHash: await bcrypt.hash(password, 12) },
    $inc: { sessionVersion: 1 },
    $unset: { resetHash: 1, resetExpires: 1 },
  });
  if (!result.modifiedCount) return res.status(400).json({ message: "Reset link expired or already used." });
  res.json({ message: "Password updated. Sign in to continue." });
}

module.exports = { registerUser, loginUser, forgotPassword, resetPassword, profile, validName };
