const { randomUUID } = require("node:crypto");
const jwt = require("jsonwebtoken");
const { types } = require("../models/Travel");

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
function date(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

const provider = require("./demoProvider");

function search(category, input) {
  const { origin = "", destination, start, end = "", people: rawPeople = 1, travelClass = "" } = input ?? {};
  const people = Number(rawPeople);
  const validLocation = value => typeof value === "string" && value.trim() && value.length <= 100;
  if (!types.includes(category) || !validLocation(destination) || (category !== "hotel" && !validLocation(origin))
      || !date(start) || start < today() || !Number.isInteger(people) || people < 1 || people > 9
      || !["", "Sleeper", "AC 3 Tier", "AC 2 Tier", "Chair Car"].includes(travelClass)
      || (category === "hotel" && !end) || (end && (!["hotel", "flight"].includes(category) || !date(end)
        || end <= start || Date.parse(end) - Date.parse(start) > 30 * 86_400_000))) {
    throw fail(400, "Check locations, dates and the number of travellers.");
  }
  const from = category === "hotel" ? "" : origin.trim();
  const to = destination.trim();
  if (from.toLowerCase() === to.toLowerCase()) throw fail(400, "Choose different starting and destination cities.");
  return provider.search({ category, origin: from, destination: to, start, end, people, travelClass });
}

function issueQuote(offer) {
  return jwt.sign({ offer, nonce: randomUUID() }, process.env.JWT_SECRET, { audience: "tripora-quote", expiresIn: "15m" });
}
function readQuote(quote) {
  try {
    const { offer } = jwt.verify(quote, process.env.JWT_SECRET, { algorithms: ["HS256"], audience: "tripora-quote" });
    return offer;
  } catch {
    throw fail(400, "Quote expired. Search again for a new offer.");
  }
}

module.exports = { search, providerMode: provider.mode, issueQuote, readQuote, fail, today };
