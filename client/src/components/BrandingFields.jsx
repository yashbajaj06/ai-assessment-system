import { useRef } from "react";
import toast from "react-hot-toast";
import { fileToLogoDataUrl } from "../utils/logo";

// Institute name, exam title and logo - shared by the Generate and Build
// Your Own pages. `value` is { instituteName, examTitle, logo }.
export default function BrandingFields({ value, onChange }) {
  const fileRef = useRef(null);

  async function handleFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = ""; // allow picking the same file again later
    if (!file) return;
    try {
      const logo = await fileToLogoDataUrl(file);
      onChange({ ...value, logo });
    } catch (err) {
      toast.error(err.message || "Could not use that image.");
    }
  }

  return (
    <div className="mt-4 space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <input
          placeholder="Institute name"
          maxLength={120}
          className="input-field"
          value={value.instituteName}
          onChange={(e) => onChange({ ...value, instituteName: e.target.value })}
        />
        <input
          placeholder="Exam title"
          maxLength={150}
          className="input-field"
          value={value.examTitle}
          onChange={(e) => onChange({ ...value, examTitle: e.target.value })}
        />
      </div>

      <div className="flex flex-wrap items-center gap-4">
        {value.logo ? (
          <img
            src={value.logo}
            alt="Logo preview"
            className="h-14 max-w-[200px] rounded-lg border border-slate-200 bg-white object-contain p-1"
          />
        ) : (
          <div className="flex h-14 w-28 items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-400">
            No logo
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={handleFile} />
        <button type="button" onClick={() => fileRef.current && fileRef.current.click()} className="btn-secondary !py-1.5 !px-3 text-sm">
          {value.logo ? "Change logo" : "Upload logo"}
        </button>
        {value.logo && (
          <button
            type="button"
            onClick={() => onChange({ ...value, logo: "" })}
            className="text-sm font-semibold text-rose-500 hover:underline"
          >
            Remove
          </button>
        )}
        <p className="w-full text-xs text-slate-400">
          Shown at the top of the PDF and DOCX. PNG, JPEG, WebP or GIF — it's resized automatically.
        </p>
      </div>
    </div>
  );
}
