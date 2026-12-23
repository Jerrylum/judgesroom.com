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
		expect(summary.body).toContain('Repeated limit hits');
		expect(summary.body).toContain('Rooms that ran out of credits more than once.');
		expect(summary.body).toContain('Rooms with activity in the last 24 hours, including deleted rooms.');
		expect(summary.body).not.toContain('About these samples');
		expect(summary.body).toContain('Maintenance');
		expect(summary.body).not.toContain('Usage history is unavailable.');
		expect(summary.body).not.toContain('Show room ID');
	});

	it('keeps the room id inside the row menu', () => {
		const { body } = render(Page, {
			props: {
				form: null,
				data: {
					rooms: [
						{
							durableObjectId: 'abc',
							roomId: 'public-room',
							eventName: 'Stored Event',
							program: 'V5RC',
							sku: null,
							divisionId: null,
							judgeCount: 0,
							teamCount: 0,
							suspended: false,
							deleting: false,
							createdAt: null,
							updatedAt: null,
							syncedAt: 1
						}
					],
					usage: null
				}
			}
		});
		expect(body).toContain('Actions for Stored Event');
		expect(body).not.toContain('public-room');
		expect(body).not.toContain('Show room ID');
		expect(body).not.toContain('>Room ID<');
		expect(body).not.toContain('Page 1 of');
	});

	it('pages the room list when more than one page is needed', () => {
		const rooms = Array.from({ length: 21 }, (_, index) => ({
			durableObjectId: `room-${index}`,
			roomId: null,
			eventName: `Event ${index}`,
			program: 'V5RC',
			sku: null,
			divisionId: null,
			judgeCount: 0,
			teamCount: 0,
			suspended: false,
			deleting: false,
			createdAt: null,
			updatedAt: null,
			syncedAt: 1
		}));
		const { body } = render(Page, {
			props: {
				form: null,
				data: { rooms, usage: null }
			}
		});
		expect(body).toContain('Event 0');
		expect(body).toContain('Event 19');
		expect(body).not.toContain('Event 20');
		expect(body).toContain('Page 1 of 2');
		expect(body).toContain('Next');
	});

	it('says backfill is not configured without naming a Worker', () => {
		const { body } = render(Page, {
			props: {
				form: {
					backfill: { configured: false, read: 0, skipped: 0, done: false },
					policy: undefined,
					policyError: undefined
				},
				data: { rooms: [], usage: null }
			}
		});
		expect(body).toContain('Backfill is not configured.');
		expect(body).not.toContain('on this Worker');
	});
});
