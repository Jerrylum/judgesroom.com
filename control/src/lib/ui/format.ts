export const PAGE_SIZE = 20;

export function formatCount(value: number): string {
	return value.toLocaleString('en-US');
}

/** Axis label for a UTC instant. Midnight ticks show the UTC date. */
export function formatUtcTick(value: Date): string {
	const iso = value.toISOString();
	if (value.getUTCHours() === 0 && value.getUTCMinutes() === 0) {
		return iso.slice(5, 10);
	}
	return iso.slice(11, 16);
}

export function pageCount(total: number, size = PAGE_SIZE): number {
	return Math.max(1, Math.ceil(total / size));
}

export function pageSlice<T>(items: T[], page: number, size = PAGE_SIZE): T[] {
	const current = Math.min(Math.max(1, page), pageCount(items.length, size));
	const start = (current - 1) * size;
	return items.slice(start, start + size);
}

export function roomStatus(room: { deleting: boolean; suspended: boolean }): 'Open' | 'Suspended' | 'Deleting' {
	if (room.deleting) {
		return 'Deleting';
	}
	if (room.suspended) {
		return 'Suspended';
	}
	return 'Open';
}
