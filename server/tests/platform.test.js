const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const jwt = require("jsonwebtoken");
const createApp = require("../app");
const { search, issueQuote, readQuote } = require("../services/inventory");
const { validSignature } = require("../services/razorpay");
const { Booking } = require("../models/Travel");

process.env.JWT_SECRET = "tripora-test-only";
const query = { origin: "Pune", destination: "Goa", start: "2099-04-11", end: "2099-04-13", people: 2 };

test("each category prices branded demo offers and validates real calendar dates", () => {
  for (const type of ["flight", "train", "bus", "hotel"]) {
    const offers = search(type, { ...query, end: ["flight", "hotel"].includes(type) ? query.end : "" });
    assert.equal(offers.length, 2);
    assert.ok(offers.every(item => item.provider === "demo" && item.amount > 0 && Number.isInteger(item.amount)));
  }
  assert.throws(() => search("flight", { ...query, start: "2099-02-30" }), { status: 400 });
  assert.throws(() => search("hotel", { ...query, end: "" }), { status: 400 });
});

test("quote amount is signed and quote audience is enforced", () => {
  const [offer] = search("hotel", query);
  const quote = issueQuote(offer);
  assert.deepEqual(readQuote(quote), offer);
  assert.throws(() => readQuote(jwt.sign({ offer }, process.env.JWT_SECRET)), { status: 400 });
  assert.throws(() => readQuote(quote + "x"), { status: 400 });
});

test("signature binds the payment to the order and rejects malformed values", () => {
  const secret = "test-secret";
  const signature = createHmac("sha256", secret).update("order_X|pay_Y").digest("hex");
  assert.equal(validSignature("order_X", "pay_Y", signature, secret), true);
  assert.equal(validSignature("order_X", "pay_Z", signature, secret), false);
  assert.equal(validSignature("order_X", "pay_Y", "ff", secret), false);
});

test("booking schema rejects invalid category, amount and status", async () => {
  await assert.rejects(new Booking({ category: "taxi", amount: -1, status: "paid" }).validate(), error =>
    ["category", "amount", "status", "owner", "reference"].every(field => error.errors[field]));
});

test("HTTP routes protect account, order, private bookings and admin data", async t => {
  const server = createApp().listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  t.after(() => server.close());
  const call = (path, options) => fetch(`http://localhost:${server.address().port}/api${path}`, options);
  const post = (path, body) => call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  for (const path of ["/auth/me", "/travel/bookings", "/admin/overview", "/ai/conversations"]) {
    assert.equal((await call(path)).status, 401);
  }
  assert.equal((await post("/payments/TP-UNKNOWN/order", {})).status, 401);
  assert.equal((await post("/auth/register", { name: "A", email: "bad", password: "short", role: "admin" })).status, 400);
  assert.equal((await post("/auth/login", { email: [], password: "short" })).status, 400);
  const response = await post("/travel/search/hotel", query);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.mode, "demo");
  assert.equal(readQuote(data.items[0].quote).amount, data.items[0].amount);
});
