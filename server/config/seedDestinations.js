const { Destination } = require("../models/Travel");
const catalog = require("./destinations.json");

async function seedDestinations() {
  await Destination.bulkWrite(catalog.map(({ slug, ...details }) => ({
    updateOne: { filter: { slug }, update: { $setOnInsert: { slug, ...details } }, upsert: true },
  })));
}
module.exports = seedDestinations;
