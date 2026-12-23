import { BACKFILL_PAGE_SIZE, type DurableObjectPage, type ListedBackfillApply } from '@judgesroom.com/worker/src/directory/backfill';

export type BackfillPageResult = {
	configured: boolean;
	read: number;
	skipped: number;
	done: boolean;
	error?: string;
};

export type BackfillStateResult = {
	configured: boolean;
	cursor: string | null;
	done: boolean;
};

export type BackfillListEnv = {
	CLOUDFLARE_API_TOKEN?: string;
	CLOUDFLARE_ACCOUNT_ID?: string;
	ROOM_NAMESPACE_ID?: string;
};

export type BackfillAdmin = {
	getBackfillState(): Promise<BackfillStateResult>;
	applyListedBackfillPage(input: ListedBackfillApply): Promise<BackfillPageResult>;
};

const ACCOUNT_ID = /^[a-f0-9]{32}$/i;
const NAMESPACE_ID = /^[a-f0-9]{32}$/i;

export function backfillListingConfigured(env: BackfillListEnv): boolean {
	return Boolean(env.CLOUDFLARE_API_TOKEN) && ACCOUNT_ID.test(env.CLOUDFLARE_ACCOUNT_ID ?? '') && NAMESPACE_ID.test(env.ROOM_NAMESPACE_ID ?? '');
}

/** List one page, then ask the room Worker to wake those stored rooms. */
export async function runBackfillPage(
	env: BackfillListEnv,
	admin: BackfillAdmin,
	fetchImpl: typeof fetch = fetch
): Promise<BackfillPageResult> {
	if (!backfillListingConfigured(env)) {
		return { configured: false, read: 0, skipped: 0, done: false };
	}

	const state = await admin.getBackfillState();
	if (!state.configured) {
		return { configured: false, read: 0, skipped: 0, done: false };
	}
	if (state.done) {
		return { configured: true, read: 0, skipped: 0, done: true };
	}

	let page: DurableObjectPage;
	try {
		page = await listDurableObjectPage(env, state.cursor, fetchImpl);
	} catch (error) {
		console.error(
			JSON.stringify({
				event: 'directory_list_failed',
				message: error instanceof Error ? error.message : 'directory list failed'
			})
		);
		return { configured: true, read: 0, skipped: 0, done: false, error: 'Backfill failed' };
	}

	return admin.applyListedBackfillPage({ cursor: state.cursor, page });
}

async function listDurableObjectPage(env: BackfillListEnv, cursor: string | null, fetchImpl: typeof fetch): Promise<DurableObjectPage> {
	const token = env.CLOUDFLARE_API_TOKEN ?? '';
	const accountId = env.CLOUDFLARE_ACCOUNT_ID ?? '';
	const namespaceId = env.ROOM_NAMESPACE_ID ?? '';
	const url = new URL(
		`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/workers/durable_objects/namespaces/${encodeURIComponent(namespaceId)}/objects`
	);
	url.searchParams.set('limit', String(BACKFILL_PAGE_SIZE));
	if (cursor) {
		url.searchParams.set('cursor', cursor);
	}
	const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
	if (!response.ok) {
		throw new Error('directory list failed');
	}
	const body = (await response.json()) as {
		success?: boolean;
		result?: Array<{ id?: string; hasStoredData?: boolean }>;
		result_info?: { cursor?: string };
	};
	if (!body.success || !body.result) {
		throw new Error('directory list failed');
	}
	return {
		objects: body.result.flatMap((object) => (object.id ? [{ id: object.id, hasStoredData: object.hasStoredData === true }] : [])),
		nextCursor: body.result_info?.cursor || null
	};
}
