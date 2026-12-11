import { useEffect, useState } from "react";
import { AuthContext } from "./auth";
import api from "../services/api";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [restoring, setRestoring] = useState(() => Boolean(localStorage.getItem("tripora_token")));

  useEffect(() => {
    const savedToken = localStorage.getItem("tripora_token");
    if (!savedToken) return;
    const controller = new AbortController();
    api.get("/auth/me", { signal: controller.signal }).then(({ data }) => {
      if (localStorage.getItem("tripora_token") === savedToken) setUser(data.user);
    }).catch(error => {
      if (error.response?.status === 401 && localStorage.getItem("tripora_token") === savedToken) {
        localStorage.removeItem("tripora_token");
        setUser(null);
      }
    }).finally(() => {
      if (!controller.signal.aborted) setRestoring(false);
    });
    return () => controller.abort();
  }, []);

  async function authenticate(path, fields) {
    const { data } = await api.post(path, fields);
    localStorage.setItem("tripora_token", data.token);
    localStorage.removeItem("tripora_user");
    setUser(data.user);
    setRestoring(false);
  }

  async function logout() {
    const pending = api.post("/auth/logout");
    localStorage.removeItem("tripora_token");
    localStorage.removeItem("tripora_user");
    setUser(null);
    setRestoring(false);
    await pending.catch(() => {});
  }

  return <AuthContext.Provider value={{
    user, restoring, logout, updateUser: setUser,
    login: (email, password) => authenticate("/auth/login", { email, password }),
    register: (name, email, password) => authenticate("/auth/register", { name, email, password }),
  }}>{children}</AuthContext.Provider>;
}
