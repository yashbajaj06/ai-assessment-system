import api from "./axios";
import { getToken } from "../utils/session";

function failure(message) {
  const err = new Error(message);
  err.friendlyMessage = message;
  return err;
}

// Starts generating a paper and reports progress as it happens.
// `onEvent` receives: start, section_start, section_done, ping, result, error.
// Resolves when the stream ends; rejects with an Error whose
// `friendlyMessage` is ready to show. Aborting through `signal` rejects with
// an AbortError, which callers should treat as "the person cancelled".
export async function streamGenerate(payload, onEvent, signal) {
  // Very old browsers can't read a response as it arrives. Fall back to the
  // one-shot endpoint - same paper, just no live progress.
  if (typeof ReadableStream === "undefined") {
    const res = await api.post("/assessments/generate", payload);
    onEvent({ event: "result", assessment: res.data.assessment });
    return;
  }

  const token = getToken();
  let res;
  try {
    res = await fetch(`${api.defaults.baseURL}/assessments/generate/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw failure(
      "Couldn't reach the server. Make sure it is running (npm run dev in the server folder) and that the page is opened at the address Vite shows, then try again."
    );
  }

  if (!res.ok) {
    // Problems found before streaming starts (bad input, free limit, rate limit) come back as normal JSON.
    let message = "Something went wrong.";
    try {
      const body = await res.json();
      if (body && body.message) message = body.message;
    } catch {
      // not JSON - keep the generic message
    }
    throw failure(message);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const handleLine = (line) => {
    if (!line.trim()) return;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return; // ignore a damaged line rather than abandoning the whole paper
    }
    onEvent(event);
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        handleLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
      }
    }
    handleLine(buffer + decoder.decode());
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw failure("The connection dropped while generating. Please try again.");
  }
}
