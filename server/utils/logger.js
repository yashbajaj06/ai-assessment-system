/**
 * Minimal structured logger - consistent, greppable, timestamped lines
 * instead of bare console.log calls scattered through the codebase.
 * Not a replacement for a real log aggregator in production, but a clear
 * step up from unstructured console output.
 */
function timestamp() {
  return new Date().toISOString();
}

function format(level, message, meta) {
  const base = `[${timestamp()}] [${level}] ${message}`;
  if (meta && Object.keys(meta).length) {
    try {
      return `${base} ${JSON.stringify(meta)}`;
    } catch {
      return base;
    }
  }
  return base;
}

module.exports = {
  info: (message, meta) => console.log(format("INFO", message, meta)),
  warn: (message, meta) => console.warn(format("WARN", message, meta)),
  error: (message, meta) => console.error(format("ERROR", message, meta)),
};
