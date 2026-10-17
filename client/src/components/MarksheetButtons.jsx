import { useState } from "react";
import toast from "react-hot-toast";
import api from "../api/axios";
import { saveBlob, blobErrorMessage } from "../utils/download";

// "Download marksheet" and (optionally) "Email marksheet" for one finished attempt.
//   pdfUrl / pdfParams  where the PDF comes from
//   emailUrl / emailBody  where to POST to have it e-mailed (leave out to hide the button)
export default function MarksheetButtons({ pdfUrl, pdfParams, emailUrl, emailBody, filename = "marksheet.pdf", className = "", small = false }) {
  const [busy, setBusy] = useState("");
  const size = small ? "!py-1 !px-2.5 text-xs" : "text-sm";

  async function download() {
    setBusy("pdf");
    try {
      const res = await api.get(pdfUrl, { params: pdfParams, responseType: "blob" });
      saveBlob(res.data, filename);
    } catch (err) {
      toast.error(await blobErrorMessage(err, "Could not download the marksheet."));
    } finally {
      setBusy("");
    }
  }

  async function email() {
    setBusy("mail");
    try {
      const res = await api.post(emailUrl, emailBody || {});
      if (res.data.sent) toast.success(res.data.message);
      else toast(res.data.message, { icon: "ℹ️", duration: 6000 });
    } catch (err) {
      toast.error(err.friendlyMessage || "Could not send the marksheet.");
    } finally {
      setBusy("");
    }
  }

  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className}`}>
      <button type="button" onClick={download} disabled={!!busy} className={`btn-secondary ${size}`}>
        {busy === "pdf" ? "Preparing..." : "Download marksheet (PDF)"}
      </button>
      {emailUrl && (
        <button type="button" onClick={email} disabled={!!busy} className={`btn-secondary ${size}`}>
          {busy === "mail" ? "Sending..." : "Email marksheet"}
        </button>
      )}
    </span>
  );
}
