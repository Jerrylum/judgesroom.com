import { env } from 'cloudflare:workers';
import type { Handle } from '@sveltejs/kit/hooks';
import { requestAllowed } from '#lib/access.ts';

export const handle: Handle = async ({ event, resolve }) => {
	const allowed = await requestAllowed({
		enforcement: env.CONTROL_ACCESS,
		assertion: event.request.headers.get('Cf-Access-Jwt-Assertion'),
		teamDomain: env.ACCESS_TEAM_DOMAIN,
		audience: env.ACCESS_AUD,
		now: Date.now()
	});
	if (!allowed) {
		return new Response('Unauthorized', {
			status: 401,
			headers: { 'cache-control': 'private, no-store' }
		});
	}

	const response = await resolve(event);
	response.headers.set('cache-control', 'private, no-store');
	return response;
};
