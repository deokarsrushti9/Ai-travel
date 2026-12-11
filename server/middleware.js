const jwt = require("jsonwebtoken");
const User = require("./models/User");

async function protect(req, res, next) {
  let decoded;
  try {
    const header = req.headers.authorization || "";
    decoded = jwt.verify(header.startsWith("Bearer ") ? header.slice(7) : "", process.env.JWT_SECRET, { algorithms: ["HS256"] });
    if (!/^[a-f\d]{24}$/i.test(decoded.id)) throw new Error();
  } catch {
    return res.status(401).json({ message: "Session expired. Please sign in again." });
  }
  const user = await User.findById(decoded.id).select("+sessionVersion");
  if (!user || (decoded.version ?? 0) !== (user.sessionVersion ?? 0)) {
    return res.status(401).json({ message: "Session expired. Please sign in again." });
  }
  req.user = user;
  next();
}

protect.admin = (req, res, next) => req.user.role === "admin"
  ? next()
  : res.status(403).json({ message: "Administrator access required." });

module.exports = protect;
