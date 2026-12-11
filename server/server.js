require("dotenv").config();
const connectDB = require("./config/db");
const createApp = require("./app");

async function start() {
  if (!process.env.MONGO_URI || !process.env.JWT_SECRET) {
    throw new Error("Set MONGO_URI and JWT_SECRET in server/.env.");
  }
  await connectDB();
  await require("./config/seedDestinations")();
  const port = process.env.PORT || 5000;
  createApp().listen(port, () => console.log(`Tripora API listening on ${port}`));
}

start().catch(() => {
  console.error("Tripora API startup failed. Check environment configuration and MongoDB connectivity.");
  process.exitCode = 1;
});
