const express = require("express");
const cors = require("cors");
const auth = require("./routes/authRoutes");

function throttle(limit) {
  const clients = new Map();
  let reset = Date.now() + 60_000;
  return (req, res, next) => {
    if (Date.now() >= reset) {
      clients.clear();
      reset = Date.now() + 60_000;
    }
    const key = req.ip;
    if (clients.size >= 10000 && !clients.has(key)) return res.sendStatus(429);
    const hits = (clients.get(key) ?? 0) + 1;
    clients.set(key, hits);
    if (hits > limit) return res.set("Retry-After", "60").status(429).json({ message: "Too many requests. Try again shortly." });
    next();
  };
}

function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173" }));
  app.use(express.json({ limit: "64kb" }));
  app.use("/api", throttle(150));
  app.use("/api/auth", throttle(25), auth);
  app.use("/api/payments", require("./routes/payments"));
  app.use("/api/admin", require("./routes/admin"));
  app.use("/api/ai", throttle(12), require("./routes/assistant"));
  app.use("/api/travel", require("./routes/travel"));
  app.get("/", (req, res) => res.send("Tripora API is running"));
  app.use((req, res) => res.status(404).json({ message: "Route not found." }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.code === 11000) return res.status(409).json({ message: "This record already exists." });
    if (error.name === "ValidationError" || error.name === "CastError") return res.status(400).json({ message: "Invalid data." });
    if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ message: error.message });
    if (error.status === 503) return res.status(503).json({ message: error.message });
    console.error(req.method, error.name);
    res.status(500).json({ message: "Request failed. Please try again." });
  });
  return app;
}

module.exports = createApp;


