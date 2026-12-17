import type { BackfillState } from './directory';

export const BACKFILL_PAGE_SIZE = 5;

export type ListedDurableObject = {
	id: string;
	hasStoredData: boolean;
};

export type DurableObjectPage = {
	objects: ListedDurableObject[];
	nextCursor: string | null;
};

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
