import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/auth.js";
import api from "../services/api";
import { Page, Status } from "./shared";

export function ProfilePage() {
  const { user, updateUser } = useAuth();
  const [state, setState] = useState({});
  async function save(event) {
    event.preventDefault();
    setState({ loading: true });
    try {
      const { data } = await api.patch("/auth/me", Object.fromEntries(new FormData(event.currentTarget)));
      updateUser(data.user);
      setState({ message: "Profile updated." });
    } catch (error) { setState({ error: error.message }); }
  }
  return <Page title="Your profile"><p>{user.email}</p>
    <form className="platform-fields" onSubmit={save}>
      <label>Full name<input name="name" defaultValue={user.name} maxLength={100} required /></label>
      <button disabled={state.loading}>Save profile</button>
    </form><Status {...state} />
  </Page>;
}

export function PasswordPage({ reset }) {
  const [state, setState] = useState({});
  const navigate = useNavigate();
  const location = useLocation();
  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setState({ loading: true });
    try {
      const { data } = await api.post(reset ? "/auth/reset-password" : "/auth/forgot-password", reset ? { ...fields, token: location.hash.slice(1) } : fields);
      if (reset) navigate("/reset-password", { replace: true });
      setState({ message: data.message, done: true });
    } catch (error) { setState({ error: error.message }); }
  }
  return <Page title={reset ? "Choose a new password" : "Reset your password"}>
    {!state.done && <form className="platform-fields" onSubmit={submit}>
      {reset ? <label>New password<input type="password" name="password" minLength={8} autoComplete="new-password" required /></label>
        : <label>Email address<input type="email" name="email" autoComplete="email" required /></label>}
      <button disabled={state.loading}>{reset ? "Update password" : "Send reset link"}</button>
    </form>}
    <Status {...state} /><Link to="/login">Back to sign in</Link>
  </Page>;
}
