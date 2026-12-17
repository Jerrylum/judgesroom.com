import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Page from './+page.svelte';

describe('room page', () => {
	it('renders an unknown creation time and a blank room id', () => {
		const { body } = render(Page, {
			props: {
				form: null,
				data: {
					room: {
						durableObjectId: 'abc',
						roomId: null,
						eventName: 'Stored Event',
						program: 'V5RC',
						sku: 'RE-VIQRC-24-9999',
						divisionId: null,
						judgeCount: 0,
						teamCount: 0,
						suspended: false,
						deleting: false,
						createdAt: null,
						updatedAt: null,
						syncedAt: 1_700_000_000_000
					}
				}
			}
		});

		expect(body).toContain('Stored Event');
		expect(body).toContain('href="https://events.vex.com/RE-VIQRC-24-9999.html"');
		expect(body).toContain('Unknown');
		expect(body).not.toContain('secret');
		expect(body).toContain('>Refresh<');
		const roomValue = body.match(/font-mono text-xs">([^<]*)</);
		expect(roomValue?.[1]).toBe('');
	});
});
