import { describe, expect, it, vi } from 'vitest';
import { backfillListingConfigured, runBackfillPage, type BackfillAdmin, type BackfillListEnv } from './backfill';

const accountId = 'a'.repeat(32);
const namespaceId = 'b'.repeat(32);
const token = 'list-token';

function env(overrides: Partial<BackfillListEnv> = {}): BackfillListEnv {
	return {
		CLOUDFLARE_API_TOKEN: token,
		CLOUDFLARE_ACCOUNT_ID: accountId,
		ROOM_NAMESPACE_ID: namespaceId,
		...overrides
	};
}

function admin(overrides: Partial<BackfillAdmin> = {}): BackfillAdmin {
	return {
		getBackfillState: async () => ({ configured: true, cursor: null, done: false }),
		applyListedBackfillPage: async ({ page }) => ({
			configured: true,
			read: page.objects.filter((object) => object.hasStoredData).length,
			skipped: page.objects.filter((object) => !object.hasStoredData).length,
			done: page.nextCursor == null
		}),
		...overrides
	};
}

describe('control room backfill', () => {
	it('reports that listing is not configured when a list secret is missing', async () => {
		expect(backfillListingConfigured(env({ CLOUDFLARE_API_TOKEN: '' }))).toBe(false);
		const fetchImpl = vi.fn();
		const apply = vi.fn();
		const result = await runBackfillPage(env({ ROOM_NAMESPACE_ID: 'short' }), admin({ applyListedBackfillPage: apply }), fetchImpl);
		expect(result).toEqual({ configured: false, read: 0, skipped: 0, done: false });
		expect(fetchImpl).not.toHaveBeenCalled();
		expect(apply).not.toHaveBeenCalled();
	});

	it('does not list when the directory is missing or the cursor is finished', async () => {
		const fetchImpl = vi.fn();
		const apply = vi.fn();
		await expect(
			runBackfillPage(env(), admin({ getBackfillState: async () => ({ configured: false, cursor: null, done: false }), applyListedBackfillPage: apply }), fetchImpl)
		).resolves.toEqual({ configured: false, read: 0, skipped: 0, done: false });
		await expect(
			runBackfillPage(env(), admin({ getBackfillState: async () => ({ configured: true, cursor: null, done: true }), applyListedBackfillPage: apply }), fetchImpl)
		).resolves.toEqual({ configured: true, read: 0, skipped: 0, done: true });
		expect(fetchImpl).not.toHaveBeenCalled();
		expect(apply).not.toHaveBeenCalled();
	});

	it('lists one page with the stored cursor and applies that page', async () => {
		const fetchImpl = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
			const url = new URL(String(input));
			expect(url.pathname).toBe(`/client/v4/accounts/${accountId}/workers/durable_objects/namespaces/${namespaceId}/objects`);
			expect(url.searchParams.get('limit')).toBe('5');
			expect(url.searchParams.get('cursor')).toBe('page-2');
			return new Response(
				JSON.stringify({
					success: true,
					result: [
						{ id: 'empty', hasStoredData: false },
						{ id: 'stored', hasStoredData: true }
					],
					result_info: { cursor: 'page-3' }
				})
			);
		});
		const apply = vi.fn(async (_input) => ({
			configured: true,
			read: 1,
			skipped: 1,
			done: false
		}));
		const result = await runBackfillPage(
			env(),
			admin({
				getBackfillState: async () => ({ configured: true, cursor: 'page-2', done: false }),
				applyListedBackfillPage: apply
			}),
			fetchImpl
		);
		expect(result).toEqual({ configured: true, read: 1, skipped: 1, done: false });
		expect(apply).toHaveBeenCalledWith({
			cursor: 'page-2',
			page: {
				objects: [
					{ id: 'empty', hasStoredData: false },
					{ id: 'stored', hasStoredData: true }
				],
				nextCursor: 'page-3'
			}
		});
		const headers = fetchImpl.mock.calls[0]?.[1]?.headers as { Authorization?: string } | undefined;
		expect(headers?.Authorization).toBe(`Bearer ${token}`);
	});

	it('leaves the cursor alone when listing fails', async () => {
		const apply = vi.fn();
		const result = await runBackfillPage(
			env(),
			admin({ applyListedBackfillPage: apply }),
			async () => new Response('nope', { status: 403 })
		);
		expect(result).toEqual({ configured: true, read: 0, skipped: 0, done: false, error: 'Backfill failed' });
		expect(apply).not.toHaveBeenCalled();
	});
});
