export type AccessJwk = JsonWebKey & { kid?: string };

export type AccessDecisionInput = {
	enforcement: string | undefined;
	assertion: string | null;
	teamDomain: string | undefined;
	audience: string | undefined;
	now: number;
	fetchKeys?: (issuer: string) => Promise<AccessJwk[]>;
};

const keyCache = new Map<string, { expiresAt: number; keys: AccessJwk[] }>();

/** Blank enforcement is local development and records the operator as `local`. A verified token keeps its email. */
export async function accessOperator(input: AccessDecisionInput): Promise<string | null> {
	if (!input.enforcement?.trim()) {
		return 'local';
	}

	const assertion = input.assertion?.trim() ?? '';
	const issuer = accessIssuer(input.teamDomain ?? '');
	const audience = input.audience?.trim() ?? '';
	if (!assertion || !issuer || !audience) {
		return null;
	}

	try {
		const claims = await verifyAccessJwt({
			assertion,
			issuer,
			audience,
			now: input.now,
			fetchKeys: input.fetchKeys ?? fetchAccessKeys
		});
		if (!claims) {
			return null;
		}
		return typeof claims.email === 'string' && claims.email.trim() ? claims.email.trim() : 'access';
	} catch {
		return null;
	}
}

/** Blank enforcement is local development. Any other value requires a valid Access JWT. */
export async function requestAllowed(input: AccessDecisionInput): Promise<boolean> {
	return (await accessOperator(input)) !== null;
}

export function accessIssuer(teamDomain: string): string | null {
	const team = teamDomain
		.trim()
		.replace(/^https:\/\//, '')
		.replace(/\/$/, '')
		.replace(/\.cloudflareaccess\.com$/, '');
	if (!team || /[^a-zA-Z0-9-]/.test(team)) {
		return null;
	}
	return `https://${team}.cloudflareaccess.com`;
}

async function verifyAccessJwt(input: {
	assertion: string;
	issuer: string;
	audience: string;
	now: number;
	fetchKeys: (issuer: string) => Promise<AccessJwk[]>;
}): Promise<{ email?: unknown } | null> {
	const parts = input.assertion.split('.');
	if (parts.length !== 3) {
		return null;
	}
	const [encodedHeader, encodedPayload, encodedSignature] = parts;
	if (!encodedHeader || !encodedPayload || !encodedSignature) {
		return null;
	}

	const header = decodeJson(encodedHeader);
	if (!header || typeof header !== 'object') {
		return null;
	}
	const alg = (header as { alg?: unknown }).alg;
	const kid = (header as { kid?: unknown }).kid;
	if (alg !== 'RS256' || typeof kid !== 'string' || kid.length === 0) {
		return null;
	}

	const jwk = (await input.fetchKeys(input.issuer)).find((key) => key.kid === kid && key.kty === 'RSA');
	if (!jwk) {
		return null;
	}

	const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
	const signatureValid = await crypto.subtle.verify(
		'RSASSA-PKCS1-v1_5',
		key,
		decodeBase64Url(encodedSignature),
		new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
	);
	if (!signatureValid) {
		return null;
	}

	const payload = decodeJson(encodedPayload);
	if (!payload || typeof payload !== 'object') {
		return null;
	}
	const claims = payload as { iss?: unknown; aud?: unknown; exp?: unknown; nbf?: unknown; email?: unknown };
	if (claims.iss !== input.issuer || !audienceMatches(claims.aud, input.audience)) {
		return null;
	}
	if (typeof claims.exp !== 'number' || claims.exp * 1000 <= input.now) {
		return null;
	}
	if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf * 1000 > input.now)) {
		return null;
	}
	return claims;
}

function audienceMatches(aud: unknown, expected: string): boolean {
	if (typeof aud === 'string') {
		return aud === expected;
	}
	return Array.isArray(aud) && aud.some((item) => item === expected);
}

async function fetchAccessKeys(issuer: string): Promise<AccessJwk[]> {
	const cached = keyCache.get(issuer);
	if (cached && cached.expiresAt > Date.now()) {
		return cached.keys;
	}
	const response = await fetch(`${issuer}/cdn-cgi/access/certs`);
	if (!response.ok) {
		throw new Error(`Access certs responded ${response.status}`);
	}
	const body = (await response.json()) as { keys?: unknown };
	if (!Array.isArray(body.keys)) {
		throw new Error('Access certs did not include keys');
	}
	const keys = body.keys as AccessJwk[];
	keyCache.set(issuer, { expiresAt: Date.now() + 10 * 60 * 1000, keys });
	return keys;
}

function decodeJson(segment: string): unknown {
	return JSON.parse(new TextDecoder().decode(decodeBase64Url(segment)));
}

function decodeBase64Url(segment: string): Uint8Array<ArrayBuffer> {
	const padded = segment.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (segment.length % 4)) % 4);
	const binary = atob(padded);
	const bytes = new Uint8Array(new ArrayBuffer(binary.length));
	for (let index = 0; index < binary.length; index += 1) {
		bytes[index] = binary.charCodeAt(index);
	}
	return bytes;
}
