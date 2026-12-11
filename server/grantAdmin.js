require("dotenv").config();
const mongoose = require("mongoose");
const User = require("./models/User");

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email || !process.env.MONGO_URI) throw new Error("Set MONGO_URI and provide the email of an existing account.");
  await mongoose.connect(process.env.MONGO_URI);
  const result = await User.updateOne({ email }, { $set: { role: "admin" } });
  if (!result.matchedCount) throw new Error("Account not found.");
  console.log("Administrator role assigned.");
}

main().catch(() => {
  console.error("Could not assign administrator role. Check MONGO_URI and the account email.");
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
