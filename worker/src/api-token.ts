/** Current bearer layout: version || keyId || durable object id. */
export const API_TOKEN_VERSION = 1;

export const API_KEY_ID_BYTES = 16;
export const DURABLE_OBJECT_ID_BYTES = 32;
export const API_TOKEN_BYTES = 1 + API_KEY_ID_BYTES + DURABLE_OBJECT_ID_BYTES;

const DURABLE_OBJECT_ID_HEX = /^[0-9a-f]{64}$/;
const KEY_ID_HEX = /^[0-9a-f]{32}$/;

export type DecodedApiToken = {
	version: number;
	keyId: Uint8Array;
	keyIdHex: string;
	/** 64-digit hex from DurableObjectId.toString(). Never the room id. */
	durableObjectIdHex: string;
};

export function generateApiKeyId(): Uint8Array {
	const bytes = new Uint8Array(API_KEY_ID_BYTES);
	crypto.getRandomValues(bytes);
	return bytes;
}

/**
 * Build `jr_` + base64url(version || keyId || durableObjectId).
 * `durableObjectIdHex` must be `id.toString()`, not `id.name`.
 */
export function encodeApiToken(keyId: Uint8Array, durableObjectIdHex: string): string {
	if (keyId.length !== API_KEY_ID_BYTES) {
		throw new Error('API key id must be 16 bytes');
	}
	const objectId = hexToBytes(durableObjectIdHex);
	if (!objectId || objectId.length !== DURABLE_OBJECT_ID_BYTES) {
		throw new Error('Durable Object id must be 64 hex characters');
	}

	const bytes = new Uint8Array(API_TOKEN_BYTES);
	bytes[0] = API_TOKEN_VERSION;
	bytes.set(keyId, 1);
	bytes.set(objectId, 1 + API_KEY_ID_BYTES);
	return `jr_${bytesToBase64Url(bytes)}`;
}

/** Null when the prefix, version, or length is wrong. Does not check the object-id MAC. */
export function decodeApiToken(token: string): DecodedApiToken | null {
	if (!token.startsWith('jr_')) {
		return null;
	}
	const bytes = base64UrlToBytes(token.slice(3));
	if (!bytes || bytes.length !== API_TOKEN_BYTES || bytes[0] !== API_TOKEN_VERSION) {
		return null;
	}

	const keyId = bytes.slice(1, 1 + API_KEY_ID_BYTES);
	const durableObjectIdHex = bytesToHex(bytes.slice(1 + API_KEY_ID_BYTES));
	const keyIdHex = bytesToHex(keyId);
	if (!KEY_ID_HEX.test(keyIdHex) || !DURABLE_OBJECT_ID_HEX.test(durableObjectIdHex)) {
		return null;
	}

	return { version: bytes[0], keyId, keyIdHex, durableObjectIdHex };
}

/** SHA-256 of the key id. The database stores this, not the key id. */
export async function hashApiKeyIdHex(keyIdHex: string): Promise<string | null> {
	const bytes = hexToBytes(keyIdHex);
	if (!bytes || bytes.length !== API_KEY_ID_BYTES) {
		return null;
	}
	const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
	return bytesToHex(new Uint8Array(digest));
}

/** Leading hex characters of SHA-256(key id) shown in the key list. */
export { API_KEY_LABEL_HEX_LENGTH, apiKeyLabel } from '@judgesroom.com/protocol/src/api-key';

export function bytesToHex(bytes: Uint8Array): string {
	let hex = '';
	for (const byte of bytes) {
		hex += byte.toString(16).padStart(2, '0');
	}
	return hex;
}

function hexToBytes(hex: string): Uint8Array | null {
	const normalized = hex.trim().toLowerCase();
	if (!/^[0-9a-f]+$/.test(normalized) || normalized.length % 2 !== 0) {
		return null;
	}
	const bytes = new Uint8Array(normalized.length / 2);
	for (let i = 0; i < bytes.length; i++) {
		bytes[i] = Number.parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
	}
	return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function base64UrlToBytes(value: string): Uint8Array | null {
	if (!/^[A-Za-z0-9_-]+$/.test(value)) {
		return null;
	}
	const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4);
	try {
		const binary = atob(padded);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) {
			bytes[i] = binary.charCodeAt(i);
		}
		return bytes;
	} catch {
		return null;
	}
}
