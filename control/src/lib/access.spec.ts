import { describe, expect, it } from 'vitest';
import { accessOperator, requestAllowed, type AccessJwk } from './access';

const now = 1_700_000_000_000;
const teamDomain = 'judgesroom';
const issuer = 'https://judgesroom.cloudflareaccess.com';
const audience = 'aud-tag';

async function signingKey(): Promise<{ publicJwk: AccessJwk; privateKey: CryptoKey }> {
	const pair = await crypto.subtle.generateKey(
		{ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
		true,
		['sign', 'verify']
	);
	const publicJwk: AccessJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
	publicJwk.kid = 'test-key';
	publicJwk.alg = 'RS256';
	publicJwk.use = 'sig';
	return { publicJwk, privateKey: pair.privateKey };
}

async function sign(privateKey: CryptoKey, claims: Record<string, unknown>): Promise<string> {
	const encodedHeader = encodeJson({ alg: 'RS256', kid: 'test-key', typ: 'JWT' });
	const encodedPayload = encodeJson(claims);
	const signature = await crypto.subtle.sign(
		'RSASSA-PKCS1-v1_5',
		privateKey,
		new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
	);
	return `${encodedHeader}.${encodedPayload}.${encodeBase64Url(new Uint8Array(signature))}`;
}

function encodeJson(value: unknown): string {
	return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function encodeBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

describe('requestAllowed', () => {
	it('allows local development when access enforcement is unset', async () => {
		await expect(requestAllowed({ enforcement: undefined, assertion: null, teamDomain: undefined, audience: undefined, now })).resolves.toBe(
			true
		);
		await expect(requestAllowed({ enforcement: '   ', assertion: null, teamDomain: undefined, audience: undefined, now })).resolves.toBe(true);
	});

	it('rejects a missing assertion when access is required', async () => {
		await expect(
			requestAllowed({ enforcement: 'required', assertion: null, teamDomain, audience, now, fetchKeys: async () => [] })
		).resolves.toBe(false);
	});

	it('rejects an expired assertion and accepts a current one', async () => {
		const { publicJwk, privateKey } = await signingKey();
		const fetchKeys = async () => [publicJwk];
		const expired = await sign(privateKey, { iss: issuer, aud: audience, exp: Math.floor(now / 1000) - 10 });
		const current = await sign(privateKey, { iss: issuer, aud: [audience], exp: Math.floor(now / 1000) + 60, nbf: Math.floor(now / 1000) - 10 });

		await expect(requestAllowed({ enforcement: 'required', assertion: expired, teamDomain, audience, now, fetchKeys })).resolves.toBe(false);
		await expect(requestAllowed({ enforcement: 'required', assertion: current, teamDomain, audience, now, fetchKeys })).resolves.toBe(true);
	});

	it('rejects a token signed by a different key', async () => {
		const expected = await signingKey();
		const other = await signingKey();
		const assertion = await sign(other.privateKey, { iss: issuer, aud: audience, exp: Math.floor(now / 1000) + 60 });

		await expect(
			requestAllowed({ enforcement: 'required', assertion, teamDomain, audience, now, fetchKeys: async () => [expected.publicJwk] })
		).resolves.toBe(false);
	});

	it('rejects the wrong audience', async () => {
		const { publicJwk, privateKey } = await signingKey();
		const assertion = await sign(privateKey, { iss: issuer, aud: 'someone-else', exp: Math.floor(now / 1000) + 60 });

		await expect(
			requestAllowed({ enforcement: 'required', assertion, teamDomain, audience, now, fetchKeys: async () => [publicJwk] })
		).resolves.toBe(false);
	});

	it('records local development as local and keeps the email from a verified token', async () => {
		await expect(accessOperator({ enforcement: undefined, assertion: null, teamDomain: undefined, audience: undefined, now })).resolves.toBe(
			'local'
		);
		const { publicJwk, privateKey } = await signingKey();
		const assertion = await sign(privateKey, {
			iss: issuer,
			aud: audience,
			exp: Math.floor(now / 1000) + 60,
			email: 'ada@example.com'
		});
		await expect(
			accessOperator({ enforcement: 'required', assertion, teamDomain, audience, now, fetchKeys: async () => [publicJwk] })
		).resolves.toBe('ada@example.com');
	});
});
