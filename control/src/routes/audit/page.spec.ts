import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Page from './+page.svelte';

describe('audit log', () => {
	it('renders an empty log and one accepted change', () => {
		const empty = render(Page, { props: { data: { audits: [] } } });
		expect(empty.body).toContain('No audit records yet.');

		const filled = render(Page, {
			props: {
				data: {
					audits: [
						{
							id: 2,
							at: 1_700_000_000_000,
							operator: 'local',
							reason: 'Suspended from the room list',
							operation: 'suspend',
							durableObjectId: 'abc',
							previous: '{"suspended":false}',
							next: '{"suspended":true}',
							acknowledged: true
						}
					]
				}
			}
		});
		expect(filled.body).toContain('Suspended from the room list');
		expect(filled.body).toContain('href="/rooms/abc"');
		expect(filled.body).toContain('Accepted');
		expect(filled.body).not.toContain('No audit records yet.');
		expect(filled.body).not.toContain('Page 1 of');
	});

	it('pages the audit log when more than one page is needed', () => {
		const audits = Array.from({ length: 21 }, (_, index) => ({
			id: index + 1,
			at: 1_700_000_000_000 + index,
			operator: 'local',
			reason: `Reason ${index}`,
			operation: 'suspend',
			durableObjectId: 'abc',
			previous: null,
			next: null,
			acknowledged: true
		}));
		const { body } = render(Page, { props: { data: { audits } } });
		expect(body).toContain('Reason 0');
		expect(body).toContain('Reason 19');
		expect(body).not.toContain('Reason 20');
		expect(body).toContain('Page 1 of 2');
	});
});