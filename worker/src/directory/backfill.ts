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

/** Apply one page. A finished cursor does not sync again. Empty objects are skipped. */
export async function applyBackfillPage(input: {
	state: BackfillState;
	page: DurableObjectPage;
	sync: (durableObjectId: string) => Promise<void>;
}): Promise<{ state: BackfillState; read: number; skipped: number }> {
	if (input.state.done) {
		return { state: input.state, read: 0, skipped: 0 };
	}

	let read = 0;
	let skipped = 0;
	for (const object of input.page.objects) {
		if (!object.hasStoredData) {
			skipped += 1;
			continue;
		}
		await input.sync(object.id);
		read += 1;
	}

	return {
		state: { cursor: input.page.nextCursor, done: input.page.nextCursor == null },
		read,
		skipped
	};
}
