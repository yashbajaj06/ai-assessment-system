import { useEffect, useRef, useState } from "react";
import api from "../api/axios";

// "Sign in with Google" using Google's own button. It only appears when the
// server has a Google client id configured; otherwise it renders nothing, so
// a deployment without Google set up looks exactly as before.
let configPromise = null;
let scriptPromise = null;

function getConfig() {
  if (!configPromise) {
    configPromise = api
      .get("/auth/config")
      .then((res) => res.data.googleClientId || null)
      .catch(() => {
        configPromise = null; // try again next time
        return null;
      });
  }
  return configPromise;
}

function loadScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.defer = true;
      s.onload = resolve;
      s.onerror = () => {
        scriptPromise = null;
        reject(new Error("Google script blocked"));
      };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

export default function GoogleButton({ onCredential, text = "signin_with" }) {
  const holder = useRef(null);
  const handler = useRef(onCredential);
  handler.current = onCredential;
  const [state, setState] = useState("loading"); // loading | ready | off

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const clientId = await getConfig();
      if (!clientId) return !cancelled && setState("off");
      try {
        await loadScript();
      } catch {
        return !cancelled && setState("off"); // blocked by a network or extension: just hide it
      }
      if (cancelled || !holder.current) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (response) => response?.credential && handler.current?.(response.credential),
      });
      window.google.accounts.id.renderButton(holder.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        text,
        shape: "pill",
        width: Math.min(360, holder.current.clientWidth || 320),
      });
      setState("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, [text]);

  if (state === "off") return null;
  return (
    <div className="space-y-3">
      <div ref={holder} className="flex min-h-[44px] justify-center" aria-label="Sign in with Google" />
      <div className="flex items-center gap-3 text-xs text-slate-400">
        <span className="h-px flex-1 bg-slate-200" />
        or use your email
        <span className="h-px flex-1 bg-slate-200" />
      </div>
    </div>
  );
}
