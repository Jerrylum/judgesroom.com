import { RoomIdSchema } from '@judgesroom.com/protocol/src/room-id';

/**
 * AES-GCM seal of `room_id || room_api_token || issued_at`.
 * The token is base64url(12-byte IV || ciphertext). `room_api_token` is empty when the room has no VEX Events API Token.
 * A token opens for {@link ROOM_API_TOKEN_SEAL_TTL_MS}. The fetch route is separate.
 */
export const ROOM_API_TOKEN_SEAL_VERSION = 1;
export const ROOM_API_TOKEN_SEAL_TTL_MS = 5 * 60 * 1000;
/** Accept a seal issued this far ahead, so two isolates can disagree on the clock. */
export const ROOM_API_TOKEN_SEAL_CLOCK_SKEW_MS = 60 * 1000;

const IV_BYTES = 12;
const SEAL_KEY_BYTES = 32;
const MAX_ROOM_API_TOKEN_BYTES = 2048;

export type RoomApiTokenSeal = {
	roomId: string;
	/** Empty when this room uses the server VEX Events API Token. */
	roomApiToken: string;
	issuedAt: number;
};

export async function importRoomApiTokenSealKey(secret: string): Promise<CryptoKey | null> {
	const bytes = sealKeyBytes(secret);
	if (!bytes) {
		return null;
	}
	return crypto.subtle.importKey('raw', arrayBuffer(bytes), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** Null when the secret is blank. Throws when a value is set and is not 32 bytes of base64. */
export async function mintRoomApiTokenSealFromEnv(
	env: { ROOM_API_TOKEN_SEAL_KEY?: string },
	seal: RoomApiTokenSeal
): Promise<string | null> {
	const key = await sealKeyFromEnv(env);
	if (!key) {
		return null;
	}
	return mintRoomApiTokenSeal(key, seal);
}

export async function mintRoomApiTokenSeal(key: CryptoKey, seal: RoomApiTokenSeal): Promise<string> {
	const plaintext = encodePlaintext(seal);
	const iv = new Uint8Array(IV_BYTES);
	crypto.getRandomValues(iv);
	const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: arrayBuffer(iv) }, key, arrayBuffer(plaintext)));
	const token = new Uint8Array(iv.length + ciphertext.length);
	token.set(iv, 0);
	token.set(ciphertext, iv.length);
	return bytesToBase64Url(token);
}

/** Null when the secret is blank or the token does not open. Throws when a value is set and is not 32 bytes of base64. */
export async function openRoomApiTokenSealFromEnv(
	env: { ROOM_API_TOKEN_SEAL_KEY?: string },
	token: string,
	now: number
): Promise<RoomApiTokenSeal | null> {
	const key = await sealKeyFromEnv(env);
	if (!key) {
		return null;
	}
	return openRoomApiTokenSeal(key, token, now);
}

export async function openRoomApiTokenSeal(key: CryptoKey, token: string, now: number): Promise<RoomApiTokenSeal | null> {
	if (!Number.isSafeInteger(now)) {
		return null;
	}
	const bytes = base64UrlToBytes(token);
	if (!bytes || bytes.length <= IV_BYTES) {
		return null;
	}
	const iv = bytes.subarray(0, IV_BYTES);
	const ciphertext = bytes.subarray(IV_BYTES);
	let plaintext: Uint8Array;
	try {
		plaintext = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: arrayBuffer(iv) }, key, arrayBuffer(ciphertext)));
	} catch {
		return null;
	}
	const seal = decodePlaintext(plaintext);
	if (!seal) {
		return null;
	}
	if (seal.issuedAt > now + ROOM_API_TOKEN_SEAL_CLOCK_SKEW_MS) {
		return null;
	}
	if (now - seal.issuedAt > ROOM_API_TOKEN_SEAL_TTL_MS) {
		return null;
	}
	return seal;
}

async function sealKeyFromEnv(env: { ROOM_API_TOKEN_SEAL_KEY?: string }): Promise<CryptoKey | null> {
	const secret = env.ROOM_API_TOKEN_SEAL_KEY?.trim() ?? '';
	if (!secret) {
		return null;
	}
	const key = await importRoomApiTokenSealKey(secret);
	if (!key) {
		throw new Error('ROOM_API_TOKEN_SEAL_KEY must be 32 bytes of base64');
	}
	return key;
}

function encodePlaintext(seal: RoomApiTokenSeal): Uint8Array {
	if (!RoomIdSchema.safeParse(seal.roomId).success) {
		throw new Error('Seal room id is invalid');
	}
	if (!Number.isSafeInteger(seal.issuedAt) || seal.issuedAt < 0) {
		throw new Error('Seal issuedAt must be a non-negative integer');
	}
	const roomIdBytes = new TextEncoder().encode(seal.roomId);
	const roomApiTokenBytes = new TextEncoder().encode(seal.roomApiToken);
	if (roomIdBytes.length > 255) {
		throw new Error('Seal room id is too long');
	}
	if (roomApiTokenBytes.length > MAX_ROOM_API_TOKEN_BYTES) {
		throw new Error('Seal VEX Events API Token is too long');
	}

	const bytes = new Uint8Array(1 + 8 + 1 + roomIdBytes.length + 2 + roomApiTokenBytes.length);
	const view = new DataView(bytes.buffer);
	let offset = 0;
	bytes[offset++] = ROOM_API_TOKEN_SEAL_VERSION;
	view.setBigUint64(offset, BigInt(seal.issuedAt));
	offset += 8;
	bytes[offset++] = roomIdBytes.length;
	bytes.set(roomIdBytes, offset);
	offset += roomIdBytes.length;
	view.setUint16(offset, roomApiTokenBytes.length);
	offset += 2;
	bytes.set(roomApiTokenBytes, offset);
	return bytes;
}

function decodePlaintext(bytes: Uint8Array): RoomApiTokenSeal | null {
	const header = 1 + 8 + 1 + 2;
	if (bytes.length < header || bytes[0] !== ROOM_API_TOKEN_SEAL_VERSION) {
		return null;
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let offset = 1;
	const issuedAt = Number(view.getBigUint64(offset));
	offset += 8;
	if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) {
		return null;
	}
	const roomIdLength = bytes[offset++] ?? 0;
	if (offset + roomIdLength + 2 > bytes.length) {
		return null;
	}
	const roomId = new TextDecoder().decode(bytes.subarray(offset, offset + roomIdLength));
	offset += roomIdLength;
	const roomApiTokenLength = view.getUint16(offset);
	offset += 2;
	if (roomApiTokenLength > MAX_ROOM_API_TOKEN_BYTES || offset + roomApiTokenLength !== bytes.length) {
		return null;
	}
	const roomApiToken = new TextDecoder().decode(bytes.subarray(offset));
	if (!RoomIdSchema.safeParse(roomId).success) {
		return null;
	}
	return { roomId, roomApiToken, issuedAt };
}

/** 32 raw bytes from standard or url-safe base64. */
function sealKeyBytes(secret: string): Uint8Array | null {
	const trimmed = secret.trim().replaceAll('-', '+').replaceAll('_', '/');
	if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
		return null;
	}
	const padded = trimmed + '='.repeat((4 - (trimmed.length % 4)) % 4);
	let binary: string;
	try {
		binary = atob(padded);
	} catch {
		return null;
	}
	if (binary.length !== SEAL_KEY_BYTES) {
		return null;
	}
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

function arrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const copy = new ArrayBuffer(bytes.byteLength);
	new Uint8Array(copy).set(bytes);
	return copy;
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
