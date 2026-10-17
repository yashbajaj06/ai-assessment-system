import { useState } from "react";

// A password box with a show/hide button. The button is reachable by keyboard
// and announces its state to screen readers.
export default function PasswordInput({ value, onChange, placeholder = "Password", autoComplete = "current-password", enterKeyHint = "go", id, required = true }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        type={shown ? "text" : "password"}
        required={required}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint={enterKeyHint}
        className="input-field pr-16"
        value={value}
        onChange={onChange}
      />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        className="absolute inset-y-0 right-0 px-4 text-xs font-semibold text-slate-500 hover:text-brand-600"
      >
        {shown ? "Hide" : "Show"}
      </button>
    </div>
  );
}
