import { useEffect, useState } from "react";
import api from "../services/api";

export const money = amount => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(amount / 100);
export const dateToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

export function useLoad(path) {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api.get(path, { signal: controller.signal })
      .then(({ data }) => setState({ path, data }))
      .catch(error => { if (!controller.signal.aborted) setState({ path, error: error.message }); });
    return () => controller.abort();
  }, [path]);
  return state.path === path ? state : { loading: Boolean(path) };
}

