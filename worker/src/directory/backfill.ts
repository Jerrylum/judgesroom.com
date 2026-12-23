import type { BackfillState } from './directory';

export const BACKFILL_PAGE_SIZE = 5;
/** Cloudflare list-objects maximum. A listed page may be larger than the requested limit. */
export const BACKFILL_PAGE_LIMIT = 10_000;

const DURABLE_OBJECT_ID = /^[0-9a-f]{64}$/i;

export type ListedDurableObject = {
	id: string;
	hasStoredData: boolean;
};

export type DurableObjectPage = {
	objects: ListedDurableObject[];
	nextCursor: string | null;
};

export type ListedBackfillApply = {
	cursor: string | null;
	page: DurableObjectPage;
};

/** Accept one listed page from the Control Room. A missing id, a bad object id, or a bad cursor is rejected. */
export function parseDurableObjectPage(value: unknown): DurableObjectPage | null {
	if (!value || typeof value !== 'object') {
		return null;
	}
	const page = value as { objects?: unknown; nextCursor?: unknown };
	if (!Array.isArray(page.objects) || page.objects.length > BACKFILL_PAGE_LIMIT) {
		return null;
	}
	if (page.nextCursor !== null && typeof page.nextCursor !== 'string') {
		return null;
	}
	const objects: ListedDurableObject[] = [];
	for (const object of page.objects) {
		if (!object || typeof object !== 'object') {
			return null;
		}
		const listed = object as { id?: unknown; hasStoredData?: unknown };
		if (typeof listed.id !== 'string' || !DURABLE_OBJECT_ID.test(listed.id) || typeof listed.hasStoredData !== 'boolean') {
			return null;
		}
		objects.push({ id: listed.id, hasStoredData: listed.hasStoredData });
	}
	return {
		objects,
		nextCursor: normalizeBackfillCursor(page.nextCursor)
	};
}

/** Accept the cursor that listed this page, plus the page itself. */
export function parseListedBackfillApply(value: unknown): ListedBackfillApply | null {
	if (!value || typeof value !== 'object') {
		return null;
	}
	const input = value as { cursor?: unknown; page?: unknown };
	if (input.cursor !== null && typeof input.cursor !== 'string') {
		return null;
	}
	const page = parseDurableObjectPage(input.page);
	if (!page) {
		return null;
	}
	return { cursor: normalizeBackfillCursor(input.cursor), page };
}

export function backfillCursorMatches(stored: string | null, expected: string | null): boolean {
	return stored === expected;
}

function normalizeBackfillCursor(value: string | null): string | null {
	return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Apply one page. A finished cursor does not sync again. Empty objects are skipped. A failed sync leaves the cursor where it was. */
export async function applyBackfillPage(input: {
	state: BackfillState;
	page: DurableObjectPage;
	sync: (durableObjectId: string) => Promise<boolean>;
}): Promise<{ state: BackfillState; read: number; skipped: number; failed: boolean }> {
	if (input.state.done) {
		return { state: input.state, read: 0, skipped: 0, failed: false };
	}

	let read = 0;
	let skipped = 0;
	for (const object of input.page.objects) {
		if (!object.hasStoredData) {
			skipped += 1;
			continue;
		}
		const synced = await input.sync(object.id);
		if (!synced) {
			return { state: input.state, read, skipped, failed: true };
		}
		read += 1;
	}

	return {
		state: { cursor: input.page.nextCursor, done: input.page.nextCursor == null },
		read,
		skipped,
		failed: false
	};
}
