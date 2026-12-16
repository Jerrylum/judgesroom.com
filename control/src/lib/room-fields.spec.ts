import { describe, expect, it } from 'vitest';
import { formatRoomId, formatTimestamp, vexEventsUrl } from './room-fields';

describe('room fields', () => {
	it('renders an unknown creation time and a blank room id', () => {
		expect(formatTimestamp(null)).toBe('Unknown');
		expect(formatRoomId(null)).toBe('');
		expect(formatTimestamp(1_700_000_000_000)).toBe('2023-11-14 22:13 UTC');
	});

	it('links a SKU to its VEX Events page', () => {
		expect(vexEventsUrl('RE-VIQRC-24-9999')).toBe('https://events.vex.com/RE-VIQRC-24-9999.html');
		expect(vexEventsUrl(null)).toBeNull();
		expect(vexEventsUrl('')).toBeNull();
		expect(vexEventsUrl('https://example.com')).toBeNull();
	});
});
