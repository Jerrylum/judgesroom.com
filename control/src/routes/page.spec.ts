import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Page from './+page.svelte';

describe('room list', () => {
	it('shows the 24 hour summary without treating a missing query as zero', () => {
		const missing = render(Page, { props: { form: null, data: { rooms: [], usage: null } } });
		expect(missing.body).toContain('Usage history is unavailable.');
		expect(missing.body).toContain('No rooms yet.');

		const summary = render(Page, {
			props: {
				form: null,
				data: {
					rooms: [],
					usage: { credits: 80, rooms: 2, creates: 1, repeatedExhaustion: 1, refusals: 4, uploadBytes: 900 }
				}
			}
		});
		expect(summary.body).toContain('80');
		expect(summary.body).toContain('Rooms empty more than once');
		expect(summary.body).toContain('Samples from the last 24 hours.');
		expect(summary.body).not.toContain('Usage history is unavailable.');
	});
});
