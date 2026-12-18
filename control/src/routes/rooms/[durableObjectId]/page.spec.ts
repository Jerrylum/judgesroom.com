import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { RoomDirectoryListItem } from '@judgesroom.com/worker/src/directory/list-item';
import Page from './+page.svelte';

function room(overrides: Partial<RoomDirectoryListItem> = {}): RoomDirectoryListItem {
	return {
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
		syncedAt: 1_700_000_000_000,
		...overrides
	};
}

describe('room page', () => {
	it('renders an unknown creation time and a blank room id', () => {
		const { body } = render(Page, {
			props: {
				form: null,
				data: { room: room(), activity: null }
			}
		});

		expect(body).toContain('Stored Event');
		expect(body).toContain('href="https://events.vex.com/RE-VIQRC-24-9999.html"');
		expect(body).toContain('Unknown');
		expect(body).not.toContain('secret');
		expect(body).toContain('>Refresh<');
		const roomValue = body.match(/font-mono text-xs">([^<]*)</);
		expect(roomValue?.[1]).toBe('');
		expect(body).toContain('Usage history is unavailable.');
	});

	it('renders credit totals from the sampled history', () => {
		const { body } = render(Page, {
			props: {
				form: null,
				data: {
					room: room(),
					activity: {
						minutes: [],
						credits: 1200,
						refusals: 3,
						rowsRead: 40,
						rowsWritten: 2
					}
				}
			}
		});
		expect(body).toContain('1200');
		expect(body).toContain('3');
		expect(body).toContain('Rows read');
		expect(body).toContain('Samples from the last 24 hours.');
		expect(body).not.toContain('Usage history is unavailable.');
	});

	it('shows a status check after destruction is accepted and a retry only on a later deleting load', () => {
		const deletingRoom = room({ deleting: true, suspended: true });
		const pending = render(Page, {
			props: {
				data: { room: deletingRoom, activity: null },
				form: { room: deletingRoom, roomPolicy: null, pendingDestruction: true }
			}
		});
		expect(pending.body).toContain('Deletion has started.');
		expect(pending.body).toContain('href="/rooms/abc"');
		expect(pending.body).not.toContain('Try again');

		const retry = render(Page, {
			props: {
				data: { room: deletingRoom, activity: null },
				form: null
			}
		});
		expect(retry.body).toContain('Try again');
		expect(retry.body).not.toContain('Deletion has started.');
	});
});
