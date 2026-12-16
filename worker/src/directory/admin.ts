import { WorkerEntrypoint } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { directoryBackfill, rooms } from '../../directory/schema';
import { applyBackfillPage, BACKFILL_PAGE_SIZE, type DurableObjectPage } from './backfill';
import {
	getDirectoryRoom,
	listDirectoryRooms,
	readBackfillState,
	writeBackfillState,
	type DirectoryDatabase,
	type RoomDirectoryListItem
} from './directory';

const directorySchema = { rooms, directoryBackfill };

export type BackfillPageResult = {
	configured: boolean;
	read: number;
	skipped: number;
	done: boolean;
	error?: string;
};

/** Private entrypoint for the control room. Not routed on judgesroom.com. */
export class RoomAdmin extends WorkerEntrypoint<Env> {
	async listRooms(): Promise<RoomDirectoryListItem[]> {
		const db = this.directory();
		if (!db) {
			return [];
		}
		return listDirectoryRooms(db);
	}

	/** Read one directory row without waking the room. */
	async getRoom(durableObjectId: string): Promise<RoomDirectoryListItem | null> {
		const db = this.directory();
		if (!db) {
			return null;
		}
		return getDirectoryRoom(db, durableObjectId);
	}

	/** Wake one room, read its live public fields, and return the directory row. */
	async refreshRoom(durableObjectId: string): Promise<RoomDirectoryListItem | null> {
		const db = this.directory();
		if (!db) {
			return null;
		}
		try {
			const namespace = this.env.WEBSOCKET_HIBERNATION_SERVER;
			await namespace.get(namespace.idFromString(durableObjectId)).syncDirectory();
		} catch (error) {
			console.error(
				JSON.stringify({
					event: 'room_directory_publish_failed',
					message: error instanceof Error ? error.message : 'directory publish failed'
				})
			);
			return getDirectoryRoom(db, durableObjectId);
		}
		return getDirectoryRoom(db, durableObjectId);
	}

	/** Backfill one page of stored rooms. The API token stays on this Worker. */
	async backfillPage(): Promise<BackfillPageResult> {
		const db = this.directory();
		if (!db) {
			return { configured: false, read: 0, skipped: 0, done: false };
		}
		const state = await readBackfillState(db);
		if (state.done) {
			return { configured: true, read: 0, skipped: 0, done: true };
		}
		let page: DurableObjectPage;
		try {
			page = await listDurableObjectPage(this.env, state.cursor);
		} catch (error) {
			if (error instanceof Error && error.message === 'not_configured') {
				return { configured: false, read: 0, skipped: 0, done: false };
			}
			return {
				configured: true,
				read: 0,
				skipped: 0,
				done: false,
				error: 'Backfill failed'
			};
		}

		const applied = await applyBackfillPage({
			state,
			page,
			sync: (durableObjectId) => this.syncStoredRoom(durableObjectId)
		});
		await writeBackfillState(db, applied.state);
		return { configured: true, read: applied.read, skipped: applied.skipped, done: applied.state.done };
	}

	private directory(): DirectoryDatabase | null {
		if (!this.env.ROOM_DIRECTORY) {
			return null;
		}
		return drizzle(this.env.ROOM_DIRECTORY, { schema: directorySchema });
	}

	private async syncStoredRoom(durableObjectId: string): Promise<void> {
		const namespace = this.env.WEBSOCKET_HIBERNATION_SERVER;
		await namespace.get(namespace.idFromString(durableObjectId)).syncDirectory();
	}
}

async function listDurableObjectPage(env: Env, cursor: string | null): Promise<DurableObjectPage> {
	const token = env.CLOUDFLARE_API_TOKEN;
	const accountId = env.CLOUDFLARE_ACCOUNT_ID;
	const namespaceId = env.ROOM_NAMESPACE_ID;
	if (!token || !accountId || !namespaceId) {
		throw new Error('not_configured');
	}

	const url = new URL(
		`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/durable_objects/namespaces/${namespaceId}/objects`
	);
	url.searchParams.set('limit', String(BACKFILL_PAGE_SIZE));
	if (cursor) {
		url.searchParams.set('cursor', cursor);
	}
	const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
	if (!response.ok) {
		throw new Error('directory import failed');
	}
	const body = (await response.json()) as {
		success?: boolean;
		result?: Array<{ id?: string; hasStoredData?: boolean }>;
		result_info?: { cursor?: string };
	};
	if (!body.success || !body.result) {
		throw new Error('directory import failed');
	}
	return {
		objects: body.result.flatMap((object) => (object.id ? [{ id: object.id, hasStoredData: object.hasStoredData === true }] : [])),
		nextCursor: body.result_info?.cursor || null
	};
}
