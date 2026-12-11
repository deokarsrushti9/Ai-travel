import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/auth.js";
import api from "../services/api";
import { Page, Status } from "./shared";
import { money, useLoad } from "./platform";

export function Catalog() {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const catalog = useLoad(`/travel/destinations?${query}&page=${page}`);
  return <section className="tripora-platform platform-catalog">
    <h2>Destination guide</h2>
    <form className="platform-fields" onSubmit={event => {
      event.preventDefault(); setQuery(new URLSearchParams(new FormData(event.currentTarget)).toString()); setPage(1);
    }}>
      <label>Destination or attraction<input name="q" maxLength={100} /></label>
      <label>Region<select name="region">{["", "Beaches", "Mountains", "Heritage", "Backwaters"].map(region => <option value={region} key={region}>{region || "All regions"}</option>)}</select></label>
      <button>Search the guide</button>
    </form>
    <Status {...catalog} />
    {catalog.data?.items.length === 0 && <p>No destinations match your search.</p>}
    {catalog.data?.items.map(place => <article className="platform-card" key={place.slug}>
      <Link to={`/destinations/${place.slug}`}>{place.name}</Link>
      <p>{place.description} Best time to visit: {place.bestTime}.</p>
    </article>)}
    <div className="platform-actions">{page > 1 && <button onClick={() => setPage(page - 1)}>Previous page</button>}
      {catalog.data?.items.length === 20 && <button onClick={() => setPage(page + 1)}>Next page</button>}</div>
  </section>;
}

export function DestinationGuide({ slug, openAuth }) {
  const { user } = useAuth();
  const result = useLoad(`/travel/destinations/${encodeURIComponent(slug)}`);
  const [state, setState] = useState({});
  const [refresh, setRefresh] = useState(0);
  const reviews = useLoad(result.data ? `/travel/destinations/${encodeURIComponent(slug)}/reviews?v=${refresh}` : null);
  const place = result.data?.destination;
  if (!place) return null;
  async function favourite(remove) {
    if (!user) { openAuth("login"); return; }
    setState({ loading: true });
    try {
      const path = `/travel/favourites/${place._id}`;
      if (remove) await api.delete(path);
      else await api.put(path);
      setState({ message: remove ? "Removed from favourites." : "Saved to favourites." });
    } catch (error) { setState({ error: error.message }); }
  }
  async function review(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    setState({ loading: true });
    try {
      await api.put(`/travel/destinations/${slug}/review`, { rating: Number(fields.rating), comment: fields.comment });
      setState({ message: "Review saved." });
      setRefresh(count => count + 1);
      form.reset();
    } catch (error) { setState({ error: error.message }); }
  }
  return <section className="tripora-platform"><h2>Plan your visit</h2>
    <p>{place.description}</p><p>Best time to visit: {place.bestTime}</p>
    <p>Attractions: {place.attractions.join(", ")}</p><p>Nearby: {place.nearby.join(", ")}</p>
    <p>Estimated daily expenses per person: {money(place.dailyEstimate * 100)}</p>
    <div className="platform-actions"><button disabled={state.loading} onClick={() => favourite(false)}>Save to favourites</button>
      {user && <button disabled={state.loading} onClick={() => favourite(true)}>Remove from favourites</button>}</div>
    <h2>Traveller reviews</h2>
    <Status {...reviews} />
    {reviews.data?.items.length === 0 && <p>No reviews yet.</p>}
    {reviews.data?.items.map(item => <article key={item._id} className="platform-card"><strong>{item.rating} / 5</strong><p>{item.comment}</p></article>)}
    {user && <form className="platform-fields" onSubmit={review}>
      <label>Rating<select name="rating" defaultValue="5">{[5, 4, 3, 2, 1].map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Review<textarea name="comment" maxLength={1000} required /></label>
      <button disabled={state.loading}>Save review</button>
    </form>}
    <Status {...state} />
  </section>;
}

export function AdminPage() {
  const overview = useLoad("/admin/overview");
  const [page, setPage] = useState(1);
  const users = useLoad(`/admin/users?page=${page}`);
  const bookings = useLoad(`/admin/bookings?page=${page}`);
  const [state, setState] = useState({});
  const [slug, setSlug] = useState("");
  const [edit, setEdit] = useState(null);
  async function loadDestination(event) {
    event.preventDefault();
    setState({ loading: true });
    try {
      const { data } = await api.get(`/travel/destinations/${slug}`);
      setEdit(data.destination); setState({});
    } catch (error) {
      if (error.response?.status === 404) { setEdit({ slug }); setState({ message: "New destination." }); }
      else setState({ error: error.message });
    }
  }
  async function update(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const list = value => value.split("\n").map(item => item.trim()).filter(Boolean);
    setState({ loading: true });
    try {
      await api.put(`/admin/destinations/${edit.slug}`, { ...fields, dailyEstimate: Number(fields.dailyEstimate), attractions: list(fields.attractions), nearby: list(fields.nearby) });
      setState({ message: "Destination saved." });
    } catch (error) { setState({ error: error.message }); }
  }
  async function revoke(user) {
    if (!window.confirm(`Revoke all sessions for ${user.email}?`)) return;
    setState({ loading: true });
    try {
      await api.post(`/admin/users/${user._id}/revoke-sessions`);
      setState({ message: "User sessions revoked." });
    } catch (error) { setState({ error: error.message }); }
  }
  function report() {
    const rows = overview.data.bookings.map(row => [row._id.category, row._id.status, row.count, row.amount / 100].join(","));
    const blob = new Blob([["category,status,count,quoted_amount_inr", ...rows].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "tripora-booking-report.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <Page title="Tripora administration">
    <Status {...overview} /><Status {...users} /><Status {...bookings} />
    {overview.data && <article className="platform-card">
      <h2>Overview</h2><p>{overview.data.users} users · {overview.data.destinations} destinations</p>
      <p>Confirmed test payments {money(overview.data.confirmedTestAmount)}</p>
      <button onClick={report}>Download booking report</button>
      <ul>{overview.data.bookings.map(row => <li key={`${row._id.category}-${row._id.status}`}>{row._id.category} · {row._id.status} · {row.count}</li>)}</ul>
    </article>}
    <h2>Users</h2>
    {users.data?.items.map(user => <p key={user._id}>{user.name} · {user.email} · {user.role} {user.role !== "admin" && <button disabled={state.loading} onClick={() => revoke(user)}>Revoke sessions</button>}</p>)}
    <h2>Bookings</h2>
    {bookings.data?.items.map(item => <p key={item._id}>{item.reference} · {item.category} · {item.status} · {money(item.amount)}</p>)}
    <div className="platform-actions"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</button>
      <button disabled={users.data?.items.length !== 20 && bookings.data?.items.length !== 20} onClick={() => setPage(page + 1)}>Next page</button></div>
    <h2>Destination content</h2>
    <form className="platform-fields" onSubmit={loadDestination}><label>Destination slug<input value={slug} onChange={event => setSlug(event.target.value)} pattern="[a-z0-9\-]+" required /></label><button disabled={state.loading}>Open destination</button></form>
    {edit && <form key={edit.slug} className="platform-fields" onSubmit={update}>
      <label>Name<input name="name" defaultValue={edit.name} required /></label><label>Region<input name="region" defaultValue={edit.region} required /></label>
      <label>Description<textarea name="description" defaultValue={edit.description} required /></label>
      <label>Best time to visit<input name="bestTime" defaultValue={edit.bestTime} required /></label>
      <label>Attractions, one per line<textarea name="attractions" defaultValue={edit.attractions?.join("\n")} /></label>
      <label>Nearby places, one per line<textarea name="nearby" defaultValue={edit.nearby?.join("\n")} /></label>
      <label>Daily estimate in INR<input name="dailyEstimate" type="number" min="0" defaultValue={edit.dailyEstimate} required /></label>
      <button disabled={state.loading}>Save {edit.slug}</button>
    </form>}
    <Status {...state} />
  </Page>;
}
