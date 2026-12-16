/** Public VEX Events page for a stored SKU. A blank or unexpected value has no link. */
export function vexEventsUrl(sku: string | null): string | null {
	if (!sku || !/^[a-zA-Z0-9-]+$/.test(sku)) {
		return null;
	}
	return `https://events.vex.com/${sku}.html`;
}

export function formatRoomId(roomId: string | null): string {
	return roomId ?? '';
}

export function formatTimestamp(value: number | null): string {
	if (value == null) {
		return 'Unknown';
	}
	return `${new Date(value).toISOString().replace('T', ' ').slice(0, 16)} UTC`;
}
