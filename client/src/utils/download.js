// Saves an axios blob response as a file in the browser.
export function saveBlob(blobData, filename) {
  const url = window.URL.createObjectURL(new Blob([blobData]));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

// With responseType "blob", a JSON error body arrives as an unparsed Blob, so
// axios can't read err.response.data.message directly. Decode it here so the
// real reason reaches the user instead of a generic failure message.
export async function blobErrorMessage(err, fallback) {
  let message = err.friendlyMessage || fallback;
  if (err.response && err.response.data instanceof Blob) {
    try {
      const parsed = JSON.parse(await err.response.data.text());
      if (parsed.message) message = parsed.message;
    } catch {
      // not JSON - keep the fallback
    }
  }
  return message;
}

export function slugifyFilename(text) {
  return (text || "assessment").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "assessment";
}
