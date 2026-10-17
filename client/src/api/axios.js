import axios from "axios";
import { getToken } from "../utils/session";

const api = axios.create({
  // Local development: "/api" (see .env.development), which the Vite dev server
  // forwards to the backend. Production: VITE_API_URL is set on the host (Vercel)
  // to the full backend address, e.g. https://my-api.onrender.com/api
  baseURL: import.meta.env.VITE_API_URL || "/api",
  // Sections run in parallel server-side. Each section may retry Gemini,
  // try fallback Gemini models, then retry Ollama - the server caps all of
  // that at AI_TOTAL_BUDGET_MS (default 110s, see server/services/aiService.js).
  // This must stay ABOVE that cap, or the browser gives up before the backend
  // has finished and sent back its real answer (a false "timed out" error).
  timeout: 130000,
});

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Give every caller a ready-to-show message, including for cases with no
// response body at all (timeout, network down) - callers can just use
// `err.friendlyMessage` instead of re-deriving this every time.
api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.code === "ECONNABORTED") {
      err.friendlyMessage = "That took too long and timed out. Please try again.";
    } else if (!err.response) {
      err.friendlyMessage = "Couldn't reach the server. Check your connection and try again.";
    } else {
      err.friendlyMessage = err.response.data?.message || "Something went wrong.";
    }
    return Promise.reject(err);
  }
);

export default api;
