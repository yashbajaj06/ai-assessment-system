import { useEffect, useImperativeHandle, forwardRef, useState } from "react";
import api from "../api/axios";

// A small arithmetic challenge fetched from the server (see
// services/captchaService.js on the backend) - no third-party keys needed.
// Exposes getPayload()/refresh() via ref so the parent form can attach the
// answer to its submit body and fetch a new question after a failed attempt.
const CaptchaField = forwardRef(function CaptchaField(_, ref) {
  const [challenge, setChallenge] = useState(null);
  const [answer, setAnswer] = useState("");

  async function refresh() {
    setAnswer("");
    try {
      const res = await api.get("/auth/captcha");
      setChallenge(res.data);
    } catch {
      setChallenge(null);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  useImperativeHandle(ref, () => ({
    refresh,
    getPayload: () => ({ captchaId: challenge?.captchaId, captchaAnswer: answer }),
  }));

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3">
        <label htmlFor="captcha-answer" className="block text-sm font-semibold text-slate-700">
          {challenge ? `Quick check: ${challenge.question}` : "Loading verification..."}
        </label>
        <button type="button" onClick={refresh} className="text-xs font-semibold text-brand-600 hover:underline">
          New question
        </button>
      </div>
      <input
        id="captcha-answer"
        required
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        enterKeyHint="go"
        placeholder="Your answer"
        className="input-field"
        value={answer}
        onChange={(e) => setAnswer(e.target.value.replace(/[^0-9]/g, ""))}
      />
    </div>
  );
});

export default CaptchaField;
