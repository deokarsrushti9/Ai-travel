import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/auth.js";
import api from "../services/api";
import { Page, Status } from "./shared";
import { dateToday, money, useLoad } from "./platform";

const categories = { flight: "Flights", train: "Trains", bus: "Buses", hotel: "Hotels" };

export function SearchPage({ openAuth }) {
  const { category } = useParams();
  if (!Object.hasOwn(categories, category)) return <Navigate to="/search/flight" replace />;
  return <Search key={category} category={category} openAuth={openAuth} />;
}

function Search({ category, openAuth }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState({});
  const [selection, setSelection] = useState(null);
  const hotel = category === "hotel";
  async function search(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setSelection(null);
    setState({ loading: true });
    try {
      const { data } = await api.post(`/travel/search/${category}`, values);
      setState({ items: data.items });
    } catch (error) { setState({ error: error.message }); }
  }
  async function book(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setState(current => ({ ...current, booking: true, error: "" }));
    try {
      const { data } = await api.post("/travel/bookings", {
        requestId: selection.requestId, quote: selection.quote, travelers: fields.getAll("traveler"), confirmed: fields.has("confirmed"),
      });
      navigate(`/bookings/${data.booking.reference}`);
    } catch (error) { setState(current => ({ ...current, booking: false, error: error.message })); }
  }
  return <Page title={categories[category]}>
    <nav className="platform-nav" aria-label="Travel categories">
      {Object.entries(categories).map(([id, label]) => <Link to={`/search/${id}`} key={id} aria-current={category === id ? "page" : undefined}>{label}</Link>)}
    </nav>
    <p>Demo inventory. Prices and reservations are simulated.</p>
    <form onSubmit={search} className="platform-fields">
      {!hotel && <label>{category === "train" ? "Origin station" : "Starting city"}<input name="origin" required maxLength={100} /></label>}
      <label>{category === "train" ? "Destination station" : "Destination"}<input name="destination" required maxLength={100} /></label>
      <label>{hotel ? "Check-in" : "Departure"}<input name="start" type="date" min={dateToday()} required /></label>
      {(hotel || category === "flight") && <label>{hotel ? "Check-out" : "Return date (optional)"}<input name="end" type="date" min={dateToday()} required={hotel} /></label>}
      <label>{hotel ? "Guests" : "Travellers"}<input name="people" type="number" min="1" max="9" defaultValue="1" required /></label>
      {category === "train" && <label>Travel class<select name="travelClass">{["AC 3 Tier", "AC 2 Tier", "Sleeper", "Chair Car"].map(value => <option key={value}>{value}</option>)}</select></label>}
      <button disabled={state.loading || state.booking}>Search {categories[category].toLowerCase()}</button>
    </form>
    <Status loading={state.loading || state.booking} error={state.error} />
    {state.items?.map(offer => <article className="platform-card" key={offer.quote}>
      <h2>{offer.label}</h2><p>{offer.origin && `${offer.origin} → `}{offer.destination} · {offer.start}{offer.end && ` to ${offer.end}`}</p>
      <p>{offer.departure} → {offer.arrival} · {offer.details} · {money(offer.amount)} total</p>
      <button disabled={state.booking} onClick={() => user ? setSelection({ ...offer, requestId: crypto.randomUUID() }) : openAuth("login")}>{user ? "Select offer" : "Sign in to book"}</button>
      {selection?.quote === offer.quote && <form className="platform-fields" onSubmit={book}>
        {Array.from({ length: offer.people }, (_, i) => <label key={i}>{hotel ? "Guest" : "Traveller"} {i + 1}<input name="traveler" required maxLength={100} /></label>)}
        <label className="platform-check"><input name="confirmed" type="checkbox" required />Create this demo booking for {money(offer.amount)}</label>
        <button disabled={state.booking}>Continue to test checkout</button>
      </form>}
    </article>)}
  </Page>;
}

let checkoutScript;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  checkoutScript ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = resolve;
    script.onerror = () => { checkoutScript = undefined; script.remove(); reject(new Error("Razorpay checkout could not load.")); };
    document.head.append(script);
  });
  return checkoutScript;
}

export function BookingPage() {
  const { reference } = useParams();
  const record = useLoad(`/travel/bookings/${encodeURIComponent(reference)}`);
  const [state, setState] = useState({});
  const [current, setCurrent] = useState(null);
  const booking = current?.reference === reference ? current : record.data?.booking;
  const endpoint = `/payments/${encodeURIComponent(reference)}`;
  async function act(action, body) {
    setState({ loading: true });
    try {
      const { data } = await api.post(`${endpoint}/${action}`, body);
      setCurrent(data.booking);
      setState({ message: action === "reconcile" ? "Booking status refreshed." : "Booking updated." });
    } catch (error) { setState({ error: error.message }); }
  }
  async function checkout() {
    setState({ loading: true });
    try {
      await loadCheckout();
      const { data } = await api.post(`${endpoint}/order`, { confirmed: true });
      setCurrent({ ...booking, status: "payment_pending" });
      const modal = new window.Razorpay({
        key: data.keyId, amount: data.amount, currency: "INR", order_id: data.orderId, name: "Tripora test checkout",
        handler: response => act("verify", response),
        modal: { ondismiss: () => setState(currentState => ({ ...currentState, loading: false })) },
      });
      modal.on("payment.failed", () => setState({ error: "Test payment failed. Retry in Checkout or dismiss to review your booking." }));
      modal.open();
    } catch (error) { setState({ error: error.message }); }
  }
  async function download() {
    try {
      const { data } = await api.get(`/travel/bookings/${encodeURIComponent(reference)}/confirmation`);
      const url = URL.createObjectURL(new Blob([data.confirmation], { type: "text/plain" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${reference}.txt`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setState({ error: error.message }); }
  }
  return <Page title="Booking details">
    <Link to="/dashboard">My trips</Link><Status {...record} /><Status {...state} />
    {booking && <article className="platform-card">
      <h2>{booking.offer.label}</h2><p>{booking.reference}</p>
      <p>{booking.offer.destination} · {booking.offer.start} · {money(booking.amount)}</p>
      <p>Demo booking · {booking.status.replaceAll("_", " ")}</p>
      <p>{booking.travelers.map(person => person.name).join(", ")}</p>
      <Link to={`/assistant?booking=${encodeURIComponent(reference)}`}>Ask Tripora about this booking</Link>
      <div className="platform-actions">
        {["pending", "payment_pending"].includes(booking.status) && <button disabled={state.loading} onClick={checkout}>Confirm and pay {money(booking.amount)} in test mode</button>}
        {["payment_pending", "refund_pending"].includes(booking.status) && <button disabled={state.loading} onClick={() => act("reconcile")}>Check gateway status</button>}
        {booking.status === "confirmed" && <button onClick={download}>Download demo confirmation</button>}
        {booking.offer.start > dateToday() && ["pending", "confirmed"].includes(booking.status) && <button disabled={state.loading} onClick={() => {
          if (window.confirm("Cancel this demo booking?")) act("cancel", { confirmed: true });
        }}>Cancel booking</button>}
      </div>
    </article>}
  </Page>;
}

export function Dashboard() {
  const [page, setPage] = useState(1);
  const bookings = useLoad(`/travel/bookings?page=${page}`);
  const trips = useLoad(`/travel/trips?page=${page}`);
  const favourites = useLoad(`/travel/favourites?page=${page}`);
  const [readItems, setReadItems] = useState([]);
  const [notificationError, setNotificationError] = useState("");
  const notifications = useLoad("/travel/notifications");
  async function markRead(id) {
    try {
      await api.patch(`/travel/notifications/${id}`, {});
      setReadItems(current => [...current, id]);
    } catch (error) { setNotificationError(error.message); }
  }
  const items = bookings.data?.items ?? [];
  const now = dateToday();
  return <Page title="My trips">
    <nav className="platform-nav"><Link to="/plan">Plan a trip</Link><Link to="/search/flight">Find travel</Link><Link to="/profile">Profile</Link></nav>
    <Status {...bookings} /><Status {...trips} /><Status {...favourites} />
    {[[ "Upcoming bookings", items.filter(item => item.offer.start >= now && !["cancelled", "refunded"].includes(item.status)) ],
      [ "Past and closed bookings", items.filter(item => item.offer.start < now || ["cancelled", "refunded"].includes(item.status)) ]].map(([label, records]) =>
      <section key={label}><h2>{label}</h2>{!bookings.loading && !records.length && <p>No bookings on this page.</p>}
        {records.map(item => <article className="platform-card" key={item.reference}><Link to={`/bookings/${item.reference}`}>{item.offer.label} · {item.offer.destination}</Link><p>{item.offer.start} · {item.status.replaceAll("_", " ")} · {money(item.amount)}</p></article>)}
      </section>)}
    <h2>Booking updates</h2>
    <Status {...notifications} /><Status error={notificationError} />
    {notifications.data?.items.length === 0 && <p>No booking updates yet.</p>}
    {notifications.data?.items.filter(item => item.booking).map(item => <article className="platform-card" key={item._id}>
      <Link to={`/bookings/${item.booking.reference}`}>{item.booking.reference}</Link>
      <p>{item.status.replaceAll("_", " ")}</p>
      {!item.read && !readItems.includes(item._id) && <button onClick={() => markRead(item._id)}>Mark as read</button>}
    </article>)}
    <h2>Saved itineraries</h2>
    {trips.data?.items.map(trip => <article className="platform-card" key={trip._id}><Link to={`/itinerary/${trip._id}`}>{trip.destination} · {trip.itinerary.days.length} days</Link></article>)}
    {trips.data?.items.length === 0 && <p>No saved itineraries on this page.</p>}
    <h2>Favourite destinations</h2>
    {favourites.data?.items.filter(item => item.destination).map(item => <article className="platform-card" key={item._id}><Link to={`/destinations/${item.destination.slug}`}>{item.destination.name}</Link></article>)}
    {favourites.data?.items.length === 0 && <p>No favourites on this page.</p>}
    <div className="platform-actions"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</button>
      <button disabled={![items, trips.data?.items, favourites.data?.items].some(list => list?.length === 20)} onClick={() => setPage(page + 1)}>Next page</button></div>
  </Page>;
}
