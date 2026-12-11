import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/auth.js";
import "./platform.css";

export function Page({ title, children }) {
  return <main className="tripora-platform"><h1>{title}</h1>{children}</main>;
}

export function Gate({ children, admin, openAuth }) {
  const { user, restoring } = useAuth();
  const location = useLocation();
  if (restoring) return <Page title="Checking your session"><p role="status">Please wait.</p></Page>;
  if (!user) return <Page title="Sign in to continue">
    <button onClick={() => openAuth("login", location.pathname + location.search)}>Sign in</button>
  </Page>;
  if (admin && user.role !== "admin") return <Page title="Administrator access required"><Link to="/">Back home</Link></Page>;
  return children;
}

export function Status({ loading, error, message }) {
  return <>{loading && <p role="status">Working on it…</p>}{error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}</>;
}
