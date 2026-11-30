/** A Judges' Room stores at most this many API keys. Revoking a key frees a slot. */
export const MAX_API_KEYS_PER_ROOM = 10;

/** wrpc error code when creating a key would exceed MAX_API_KEYS_PER_ROOM. */
export const TOO_MANY_API_KEYS = 'TOO_MANY_API_KEYS';

/** Leading hex characters of SHA-256(key id) shown beside a key. */
export const API_KEY_LABEL_HEX_LENGTH = 8;

/** A tool that has the bearer token hashes the key id and takes this same slice. */
export function apiKeyLabel(keyIdHashHex: string): string {
	return keyIdHashHex.slice(0, API_KEY_LABEL_HEX_LENGTH);
}
