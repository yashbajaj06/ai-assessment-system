/**
 * branding.js
 * Validates and normalises the "branding" block of an assessment
 * ({ instituteName, examTitle, logo }).
 *
 * The logo travels as a data URL (data:image/png;base64,...) inside the
 * JSON body, so there is no upload endpoint or file handling to secure. Only
 * PNG and JPEG are accepted - those are the two formats both the PDF and the
 * DOCX exporters can embed - and the bytes themselves are checked, not just
 * the declared type, so a renamed file can't slip through.
 */
const MAX_LOGO_BYTES = 500 * 1024;
const MAX_LOGO_DIMENSION = 4000;
const MAX_INSTITUTE_LEN = 120;
const MAX_TITLE_LEN = 150;

const DATA_URL = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/i;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngSize(buf) {
  // IHDR chunk: width and height are the first two 32-bit values after "IHDR".
  if (buf.length < 24 || buf.toString("ascii", 12, 16) !== "IHDR") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function jpegSize(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = buf[i + 1];
    // Standalone markers carry no length.
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = buf.readUInt16BE(i + 2);
    // Start-of-frame markers hold the dimensions (all except DHT, JPG, DAC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  return null;
}

// Throws an Error with a user-readable message when the logo isn't usable.
function parseLogo(dataUrl) {
  if (typeof dataUrl !== "string") throw new Error("Logo must be an image.");
  // Cheap upper bound before decoding: base64 is ~4/3 the size of the bytes.
  if (dataUrl.length > Math.ceil((MAX_LOGO_BYTES * 4) / 3) + 100) {
    throw new Error(`Logo is too large (max ${Math.round(MAX_LOGO_BYTES / 1024)} KB).`);
  }
  const m = DATA_URL.exec(dataUrl);
  if (!m) throw new Error("Logo must be a PNG or JPEG image.");

  const buffer = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if (buffer.length > MAX_LOGO_BYTES) {
    throw new Error(`Logo is too large (max ${Math.round(MAX_LOGO_BYTES / 1024)} KB).`);
  }

  let type;
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(PNG_MAGIC)) type = "png";
  else if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) type = "jpg";
  else throw new Error("Logo file isn't a valid PNG or JPEG image.");

  const declared = m[1].toLowerCase() === "png" ? "png" : "jpg";
  if (declared !== type) throw new Error("Logo file type doesn't match its content.");

  const size = type === "png" ? pngSize(buffer) : jpegSize(buffer);
  if (!size || !size.width || !size.height) throw new Error("Couldn't read the logo's dimensions.");
  if (size.width > MAX_LOGO_DIMENSION || size.height > MAX_LOGO_DIMENSION) {
    throw new Error(`Logo dimensions are too large (max ${MAX_LOGO_DIMENSION}px).`);
  }
  return { buffer, type, width: size.width, height: size.height };
}

// For the exporters: a usable logo or null. Never throws - an old saved
// assessment with a bad logo should still export, just without it.
function logoFrom(branding) {
  if (!branding || !branding.logo) return null;
  try {
    return parseLogo(branding.logo);
  } catch {
    return null;
  }
}

// Largest size that fits the box without distorting - never scaled up.
function fitBox(width, height, maxWidth, maxHeight) {
  const scale = Math.min(maxWidth / width, maxHeight / height, 1);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const asText = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Returns { branding } on success or { error } with a message for the client.
function cleanBranding(input) {
  if (input === undefined || input === null) return { branding: {} };
  if (typeof input !== "object" || Array.isArray(input)) return { error: "Branding must be an object." };

  const branding = {
    instituteName: asText(input.instituteName, MAX_INSTITUTE_LEN),
    examTitle: asText(input.examTitle, MAX_TITLE_LEN),
  };
  if (input.logo) {
    try {
      parseLogo(input.logo);
    } catch (err) {
      return { error: err.message };
    }
    branding.logo = String(input.logo).replace(/\s+/g, "");
  }
  return { branding };
}

// List views don't need the (up to ~500 KB) logo itself - just whether one exists.
function stripLogo(branding) {
  if (!branding) return branding;
  const { logo, ...rest } = branding;
  return { ...rest, hasLogo: !!logo };
}

module.exports = { parseLogo, logoFrom, fitBox, cleanBranding, stripLogo, MAX_LOGO_BYTES };
