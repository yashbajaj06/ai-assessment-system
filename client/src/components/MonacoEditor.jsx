import { useEffect, useRef } from "react";
import Editor, { loader } from "@monaco-editor/react";

// The real editor (Monaco, the same one VS Code uses). Kept in its own file so
// the page only downloads it when a coding question is on screen. The editor's
// files come from a CDN; if they can't be loaded (blocked network, offline),
// `onFail` is called and the caller falls back to a plain text box.
export default function MonacoEditor({ value, onChange, language, dark, height, readOnly, onFail }) {
  const mounted = useRef(false);

  useEffect(() => {
    let alive = true;
    loader.init().catch(() => alive && !mounted.current && onFail());
    const giveUp = setTimeout(() => alive && !mounted.current && onFail(), 12000);
    return () => {
      alive = false;
      clearTimeout(giveUp);
    };
  }, [onFail]);

  return (
    <Editor
      height={height}
      language={language}
      theme={dark ? "vs-dark" : "vs"}
      value={value}
      onChange={(v) => onChange(v ?? "")}
      onMount={() => {
        mounted.current = true;
      }}
      loading={<p className="p-4 text-xs text-slate-400">Loading the code editor...</p>}
      options={{
        readOnly,
        minimap: { enabled: false },
        fontSize: 14,
        tabSize: 4,
        insertSpaces: true,
        automaticLayout: true,
        scrollBeyondLastLine: false,
        wordWrap: "on",
        lineNumbersMinChars: 3,
        padding: { top: 10, bottom: 10 },
        renderLineHighlight: "line",
        smoothScrolling: true,
        contextmenu: false,
        accessibilitySupport: "auto",
      }}
    />
  );
}
