const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { spawn } = require("node:child_process");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createServer } = require("node:net");
const { once } = require("node:events");
const mongoose = require("mongoose");
const createApp = require("../app");
const User = require("../models/User");
const { Booking, Destination, Favourite } = require("../models/Travel");

test("Mongo-backed account, catalogue, role, ownership and checkout lifecycle", {
  skip: !process.env.TRIPORA_TEST_MONGOD,
}, async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "tripora-mongo-"));
  const reserve = createServer().listen(0, "127.0.0.1");
  await once(reserve, "listening");
  const port = reserve.address().port;
  await new Promise(resolve => reserve.close(resolve));
  const mongo = spawn(process.env.TRIPORA_TEST_MONGOD,
    ["--dbpath", dataDir, "--port", String(port), "--bind_ip", "127.0.0.1", "--logpath", join(dataDir, "mongo.log")],
    { stdio: "ignore", windowsHide: true });
  const exited = new Promise(resolve => {
    mongo.once("exit", resolve);
    mongo.once("error", resolve);
  });
  const nativeFetch = global.fetch;
  let server;
  t.after(async () => {
    global.fetch = nativeFetch;
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    mongo.kill();
    await exited;
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  });
  await mongoose.connect(`mongodb://127.0.0.1:${port}/tripora_test`, { serverSelectionTimeoutMS: 20000 });
  await Promise.all([User.init(), Booking.init(), Destination.init(), Favourite.init()]);
  await require("../config/seedDestinations")();
  process.env.JWT_SECRET = "integration-test-only";
  process.env.RAZORPAY_KEY_ID = "rzp_test_example";
  process.env.RAZORPAY_KEY_SECRET = "test-gateway-secret";
  server = createApp().listen(0);
  await once(server, "listening");
  const base = `http://localhost:${server.address().port}/api`;
  async function request(path, { method = "GET", token, body, status = 200 } = {}) {
    const response = await nativeFetch(base + path, {
      method, headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    });
    const result = response.status === 204 ? null : await response.json();
    assert.equal(response.status, status, result?.message);
    return result;
  }
  const post = (path, body, token, status) => request(path, { method: "POST", body, token, status });
  const register = email => post("/auth/register", { email, name: "Traveller", password: "test-password", role: "admin" }, undefined, 201);
  const first = await register("first@example.com");
  const second = await register("second@example.com");
  assert.equal(first.user.role, "user");
  const { token } = await post("/auth/login", { email: first.user.email, password: "test-password" });
  await post("/auth/login", { email: first.user.email, password: "wrong" }, undefined, 401);
  await request("/admin/overview", { token, status: 403 });
  await User.updateOne({ _id: second.user.id }, { role: "admin" });
  assert.equal((await request("/admin/overview", { token: second.token })).users, 2);
  const { items } = await request("/travel/destinations?q=Goa");
  assert.equal(items[0].slug, "goa");
  await request(`/travel/favourites/${items[0]._id}`, { method: "PUT", token, status: 204 });
  assert.equal((await request("/travel/favourites", { token })).items.length, 1);
  assert.equal((await request("/travel/favourites", { token: second.token })).items.length, 0);

  const offers = await post("/travel/search/train", { origin: "Pune", destination: "Goa", start: "2099-04-11", people: 1 });
  const selection = { quote: offers.items[0].quote, travelers: ["Traveller"], requestId: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa" };
  await post("/travel/bookings", selection, token, 400);
  const { booking } = await post("/travel/bookings", { ...selection, confirmed: true }, token, 201);
  const repeated = await post("/travel/bookings", { ...selection, confirmed: true }, token);
  assert.equal(repeated.booking.reference, booking.reference);
  await request(`/travel/bookings/${booking.reference}`, { token: second.token, status: 404 });
  const paymentPath = `/payments/${booking.reference}`;
  await post(paymentPath + "/order", {}, token, 400);
  const captured = { id: "pay_test", order_id: "order_test", amount: booking.amount, currency: "INR", status: "captured" };
  let orders = 0;
  global.fetch = async (url, options) => {
    const target = new URL(url);
    assert.equal(target.origin, "https://api.razorpay.com");
    const path = target.pathname;
    if (path === "/v1/orders" && options.method === "GET") return Response.json({ items: [] });
    if (path === "/v1/orders" && options.method === "POST") {
      orders++;
      assert.equal(JSON.parse(options.body).amount, booking.amount);
      return Response.json({ id: "order_test", amount: booking.amount, currency: "INR" });
    }
    if (path === "/v1/payments/pay_test") return Response.json(captured);
    if (path === "/v1/payments/pay_test/refunds") return Response.json({ items: [] });
    if (path === "/v1/payments/pay_test/refund") {
      return Response.json({ id: "rfnd_test", status: "processed", payment_id: captured.id, amount: booking.amount });
    }
    throw new Error(`Unexpected test gateway request ${path}`);
  };
  const order = await post(paymentPath + "/order", { confirmed: true }, token);
  await post(paymentPath + "/order", { confirmed: true }, token);
  assert.equal(orders, 1);
  const payment = { razorpay_payment_id: captured.id };
  await post(paymentPath + "/verify", { ...payment, razorpay_signature: "x" }, token, 400);
  payment.razorpay_signature = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(`${order.orderId}|${captured.id}`).digest("hex");
  captured.status = "authorized";
  await post(paymentPath + "/verify", payment, token, 409);
  captured.status = "captured";
  assert.equal((await post(paymentPath + "/verify", payment, token)).booking.status, "confirmed");
  const confirmation = await request(`/travel/bookings/${booking.reference}/confirmation`, { token });
  assert.match(confirmation.confirmation, /No valid travel ticket/);
  assert.equal((await post(paymentPath + "/cancel", { confirmed: true }, token)).booking.status, "refunded");
  await post("/auth/logout", undefined, token, 204);
  await request("/auth/me", { token, status: 401 });
});
