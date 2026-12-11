const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["user", "admin"], default: "user" },
  sessionVersion: { type: Number, default: 0, select: false },
  resetHash: { type: String, select: false },
  resetExpires: { type: Date, select: false },
}, { timestamps: true });

module.exports = mongoose.model("User", userSchema);
