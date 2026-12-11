const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

async function request(path, options = {}) {
  const token = localStorage.getItem("tripora_token");
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || "Request failed. Please try again.");
    error.response = { data, status: response.status };
    throw error;
  }
  return { data };
}

const send = (method, path, body) => request(path, { method, body: JSON.stringify(body) });
export default {
  get: (path, options) => request(path, options),
  post: (path, body) => send("POST", path, body),
  patch: (path, body) => send("PATCH", path, body),
  put: (path, body) => send("PUT", path, body),
  delete: path => send("DELETE", path),
};
