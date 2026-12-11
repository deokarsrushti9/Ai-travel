import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import api from "../services/api";
import { Page, Status } from "./shared";
import { money, useLoad } from "./platform";

export function GenerateItinerary() {
  const [params] = useSearchParams();
  const [state, setState] = useState({});
  const navigate = useNavigate();
  const prefs = {
    origin: params.get("from") || "Pune", destination: params.get("to") || "Goa",
    days: parseInt(params.get("duration"), 10) || 3,
    travelers: parseInt(params.get("travelers"), 10) || 2,
    budget: params.get("budget") || "Flexible", style: params.get("style") || "Relaxing",
    interests: (params.get("interests") || "").split(",").filter(Boolean),
    start_date: params.get("start") || null, transport: params.get("transport") || "any",
  };
  async function generate() {
    setState({ loading: true });
    try {
      const { data } = await api.post("/ai/plan", { preferences: prefs });
      navigate(`/itinerary/${data.trip._id}`, { replace: true });
    } catch (error) { setState({ error: error.message }); }
  }
  return <Page title={`Plan your ${prefs.destination} itinerary`}>
    <p>{prefs.origin} → {prefs.destination} · {prefs.days} days · {prefs.travelers} travellers · {prefs.budget}</p>
    <div className="platform-actions"><button disabled={state.loading} onClick={generate}>Generate and save itinerary</button><Link to="/plan">Edit preferences</Link></div>
    <Status {...state} />
  </Page>;
}

export function ItineraryDetails() {
  const { id } = useParams();
  const record = useLoad(`/ai/trips/${id}`);
  const [state, setState] = useState({});
  const trip = state.trip?._id === id ? state.trip : record.data?.trip;
  async function regenerate(day) {
    setState(current => ({ ...current, loading: true, error: "" }));
    try {
      const { data } = await api.post(`/ai/trips/${id}/regenerate`, { day });
      setState({ trip: data.trip, message: `Day ${day} updated.` });
    } catch (error) { setState(current => ({ ...current, loading: false, error: error.message })); }
  }
  return <Page title={trip ? `Your ${trip.destination} itinerary` : "Your itinerary"}>
    <Status {...record} /><Status {...state} />
    {trip && <>
      <p>AI-generated itinerary. Costs are estimates.</p>
      <p>Transport: {trip.itinerary.transport}</p><p>Accommodation: {trip.itinerary.accommodation}</p>
      <p>Daily expense estimates total {money(trip.itinerary.days.reduce((sum, day) => sum + day.estimate_inr * 100, 0))}.</p>
      {trip.itinerary.days.map(day => <article className="platform-card" key={day.day}>
        <h2>Day {day.day} · {day.title}</h2><ul>{day.activities.map((activity, index) => <li key={index}>{activity}</li>)}</ul>
        <p>Estimated expenses {money(day.estimate_inr * 100)}</p>
        <button disabled={state.loading} onClick={() => regenerate(day.day)}>Regenerate day {day.day}</button>
      </article>)}
      <p>{trip.itinerary.notes}</p>
      <Link to={`/assistant?trip=${id}`}>Discuss this itinerary with Tripora AI</Link>
    </>}
  </Page>;
}

export function AssistantPage() {
  const [params] = useSearchParams();
  const tripId = params.get("trip");
  const bookingReference = params.get("booking");
  const navigate = useNavigate();
  const history = useLoad("/ai/conversations");
  const [conversation, setConversation] = useState(null);
  const [saved, setSaved] = useState({});
  const [state, setState] = useState({});
  const [message, setMessage] = useState("");
  const known = { ...Object.fromEntries((history.data?.items ?? []).map(item => [item._id, item])), ...saved };
  async function send(event) {
    event.preventDefault();
    setState({ loading: true });
    try {
      if (tripId && event.nativeEvent.submitter?.value === "revise") {
        await api.post(`/ai/trips/${encodeURIComponent(tripId)}/revise`, { message });
        navigate(`/itinerary/${encodeURIComponent(tripId)}`);
        return;
      }
      const { data } = await api.post("/ai/chat", { message, conversationId: conversation, tripId, bookingReference });
      setConversation(data.conversation._id);
      setSaved(current => ({ ...current, [data.conversation._id]: data.conversation }));
      setMessage("");
      setState({});
    } catch (error) { setState({ error: error.message }); }
  }
  return <Page title="Tripora travel assistant">
    {bookingReference && <p>Shared booking: <Link to={`/bookings/${encodeURIComponent(bookingReference)}`}>{bookingReference}</Link></p>}
    {tripId && <Link to={`/itinerary/${tripId}`}>View the itinerary shared in this chat</Link>}
    <label>Conversation <select disabled={state.loading} value={conversation ?? ""} onChange={event => setConversation(event.target.value || null)}>
      <option value="">New conversation</option>
      {Object.values(known).map(item => <option value={item._id} key={item._id}>{item.messages[0]?.content.slice(0, 55)}</option>)}
    </select></label>
    <div aria-live="polite">{known[conversation]?.messages.map((turn, index) =>
      <article className="platform-card" key={index}><strong>{turn.role === "user" ? "You" : "Tripora"}</strong><p className="platform-chat">{turn.content}</p></article>)}</div>
    <Status {...history} /><Status {...state} />
    <form className="platform-fields" onSubmit={send}>
      <label>Message<textarea rows={4} maxLength={2000} value={message} onChange={event => setMessage(event.target.value)} required /></label>
      <div className="platform-actions"><button disabled={state.loading || !message.trim()}>Send</button>
        {tripId && <button value="revise" disabled={state.loading || !message.trim()}>Apply request to itinerary</button>}</div>
    </form>
  </Page>;
}
