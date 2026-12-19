import { describe, expect, it } from 'vitest';
import { formatUtcTick, pageCount, pageSlice } from './format';

describe('control room paging and UTC ticks', () => {
	it('pages only after a full page and keeps the last short page', () => {
		expect(pageCount(0)).toBe(1);
		expect(pageCount(20)).toBe(1);
		expect(pageCount(21)).toBe(2);
		expect(pageSlice(['a', 'b', 'c'], 2, 2)).toEqual(['c']);
		expect(pageSlice(['a', 'b', 'c'], 9, 2)).toEqual(['c']);
	});

	it('labels chart ticks in UTC', () => {
		expect(formatUtcTick(new Date('2026-12-18T00:00:00.000Z'))).toBe('12-18');
		expect(formatUtcTick(new Date('2026-12-18T08:06:00.000Z'))).toBe('08:06');
	});
});
