const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** Short random id made of letters and digits only, so it is safe in URLs, file names and object keys. */
export function uid(length = 12): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (const x of bytes) out += ALPHABET[x & 31];
  return out;
}
