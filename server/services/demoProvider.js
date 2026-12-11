const labels = {
  flight: ["Demo Air Economy", "Demo Air Flex"],
  train: ["Demo Rail Express", "Demo Rail Intercity"],
  bus: ["Demo Coach Seater", "Demo Coach Sleeper"],
  hotel: ["Demo Garden Inn", "Demo City Suites"],
};
const basePrice = { flight: 4200, train: 780, bus: 600, hotel: 2100 };

const demo = {
  mode: "demo",
  search(query) {
    const nights = query.category === "hotel" ? (Date.parse(query.end) - Date.parse(query.start)) / 86_400_000 : 1;
    return labels[query.category].map((label, index) => ({
      ...query, label, provider: "demo", currency: "INR",
      departure: query.category === "hotel" ? "14:00" : index ? "16:30" : "08:00",
      arrival: query.category === "hotel" ? "11:00" : index ? "22:00" : "13:30",
      details: {
        flight: "Economy cabin",
        train: query.travelClass || "AC 3 Tier",
        bus: `Central stop, ${query.origin} to central stop, ${query.destination}`,
        hotel: "Standard room, Wi-Fi and breakfast",
      }[query.category],
      amount: (basePrice[query.category] + index * Math.floor(basePrice[query.category] / 4))
        * query.people * nights * (query.category === "flight" && query.end ? 2 : 1) * 100,
    }));
  },
};

module.exports = demo;
