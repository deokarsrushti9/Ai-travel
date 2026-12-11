const { createHmac, timingSafeEqual } = require("node:crypto");
const { fail } = require("./inventory");

function keys() {
  const id = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!id?.startsWith("rzp_test_") || !secret) throw fail(503, "Razorpay test checkout is unavailable.");
  return { id, secret };
}

async function gateway(path, data) {
  const { id, secret } = keys();
  const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method: data ? "POST" : "GET",
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/json" },
    body: data && JSON.stringify(data),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw fail(503, "Payment provider request failed. Check booking status before retrying.");
  return response.json();
}

function validSignature(orderId, paymentId, signature, secret) {
  if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

module.exports = { gateway, keys, validSignature };
