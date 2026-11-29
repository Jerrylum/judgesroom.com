/** Leading hex characters of SHA-256(key id) shown beside a key. */
export const API_KEY_LABEL_HEX_LENGTH = 8;

/** A tool that has the bearer token hashes the key id and takes this same slice. */
export function apiKeyLabel(keyIdHashHex: string): string {
	return keyIdHashHex.slice(0, API_KEY_LABEL_HEX_LENGTH);
}
