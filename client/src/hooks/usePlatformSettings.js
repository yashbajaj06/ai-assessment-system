import { useEffect, useState } from "react";
import api from "../api/axios";
import { DEFAULT_LIMITS } from "../utils/limits";

// The limits an admin has set (max questions/sections, allowed categories).
// Starts from sensible defaults, so forms work immediately and just tighten
// up once the real values arrive. If the request fails the defaults stay -
// the server enforces the real limits either way.
export default function usePlatformSettings() {
  const [limits, setLimits] = useState(DEFAULT_LIMITS);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/assessments/settings")
      .then((res) => {
        if (!cancelled && res.data && res.data.settings) setLimits({ ...DEFAULT_LIMITS, ...res.data.settings });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return limits;
}
