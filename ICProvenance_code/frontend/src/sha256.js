// SHA-256 of a string's UTF-8 bytes as lowercase hex, using the browser's
// built-in Web Crypto (no library). Same output as Hash.sha256Hex in backend/Hash.mo.
export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  let hex = '';
  for (const byte of new Uint8Array(digest)) hex += byte.toString(16).padStart(2, '0');
  return hex;
}
