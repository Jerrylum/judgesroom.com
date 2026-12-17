import { WorkerEntrypoint } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { directoryAudit, directoryBackfill, directoryPolicy, rooms } from '../../directory/schema';
import type { RoomPolicyCommand, RoomPolicyResult, RoomPolicyState } from './policy-types';
import { applyBackfillPage, BACKFILL_PAGE_SIZE, type DurableObjectPage } from './backfill';
import { LIVE_ROOM_NOT_SUSPENDED, refuseRoomPolicyChange, roomDestructionError } from './destroy';
import {
	directoryListMirrorError,
	getDirectoryRoom,
	insertDirectoryAudit,
	listDirectoryRooms,
	mirrorDirectorySuspension,
	publicSettings,
	readBackfillState,
	readStoredPolicy,
	setDirectorySuspended,
	writeBackfillState,
	writeStoredPolicy,
	type DirectoryAuditInput,
	type DirectoryDatabase,
	type GlobalPolicy,
	type RoomDirectoryListItem
} from './directory';

const directorySchema = { rooms, directoryBackfill, directoryPolicy, directoryAudit };

export type RoomInspection = {
	room: RoomDirectoryListItem | null;
	roomPolicy: RoomPolicyState | null;
	error?: string;
	/** True only for the action that has just accepted a deletion. A later load uses the directory row. */
	pendingDestruction?: boolean;
};

export type GlobalPolicyResult = {
	policy: GlobalPolicy;
	error?: string;
	/** The policy value is not the stored row. The control room must not save it. */
	unavailable?: boolean;
};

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

	/** Wake one room, read its live public fields, and return the directory row plus its credit state. */
	async refreshRoom(durableObjectId: string): Promise<RoomInspection> {
		const db = this.directory();
		if (!db) {
			return { room: null, roomPolicy: null };
		}
		try {
			const namespace = this.env.WEBSOCKET_HIBERNATION_SERVER;
			const stub = namespace.get(namespace.idFromString(durableObjectId));
			const synced = await stub.syncDirectory();
			if (!synced) {
				return { room: await getDirectoryRoom(db, durableObjectId), roomPolicy: null, error: 'Could not update the directory' };
			}
			const roomPolicy = await stub.readRoomPolicy();
			try {
				await setDirectorySuspended(db, durableObjectId, roomPolicy.suspended);
			} catch (error) {
				logDirectoryReadFailure(error);
				return {
					room: await getDirectoryRoom(db, durableObjectId),
					roomPolicy,
					error: directoryListMirrorError(false) ?? undefined
				};
			}
			return { room: await getDirectoryRoom(db, durableObjectId), roomPolicy };
		} catch (error) {
			console.error(
				JSON.stringify({
					event: 'room_directory_publish_failed',
					message: error instanceof Error ? error.message : 'directory publish failed'
				})
			);
			return { room: await getDirectoryRoom(db, durableObjectId), roomPolicy: null };
		}
	}

	async getGlobalPolicy(): Promise<GlobalPolicyResult> {
		const db = this.directory();
		if (!db) {
			return { policy: { roomCreation: true, photoUploads: true } };
		}
		try {
			return { policy: await readStoredPolicy(db) };
		} catch (error) {
			logDirectoryReadFailure(error);
			return unreadPolicy();
		}
	}

	async setGlobalPolicy(input: GlobalPolicy & { operator: string; reason: string }): Promise<GlobalPolicyResult> {
		const db = this.directory();
		if (!db) {
			return { policy: { roomCreation: true, photoUploads: true }, error: 'Directory is not configured' };
		}
		let previous: GlobalPolicy;
		try {
			previous = await readStoredPolicy(db);
		} catch (error) {
			logDirectoryReadFailure(error);
			return unreadPolicy();
		}
		const reason = input.reason.trim();
		if (!reason) {
			return { policy: previous, error: 'A reason is required' };
		}
		const policy = { roomCreation: input.roomCreation, photoUploads: input.photoUploads };
		await writeStoredPolicy(db, policy);
		await this.recordAudit(db, {
			operator: input.operator,
			reason,
			operation: 'global-policy',
			durableObjectId: null,
			previous: publicSettings(previous),
			next: publicSettings(policy),
			acknowledged: true
		});
		return { policy };
	}

	async applyRoomPolicy(input: {
		durableObjectId: string;
		command: RoomPolicyCommand;
		operator: string;
		reason: string;
	}): Promise<RoomInspection> {
		const db = this.directory();
		if (!db) {
			return { room: null, roomPolicy: null, error: 'Directory is not configured' };
		}
		const current = await getDirectoryRoom(db, input.durableObjectId);
		const reason = input.reason.trim();
		if (!reason) {
			return { room: current, roomPolicy: null, error: 'A reason is required' };
		}
		const policyRefusal = refuseRoomPolicyChange(current);
		if (policyRefusal) {
			return { room: current, roomPolicy: null, error: policyRefusal };
		}

		const namespace = this.env.WEBSOCKET_HIBERNATION_SERVER;
		const stub = namespace.get(namespace.idFromString(input.durableObjectId));
		let result: RoomPolicyResult;
		try {
			result = await stub.applyRoomPolicy(input.command);
		} catch (error) {
			console.error(
				JSON.stringify({
					event: 'room_directory_publish_failed',
					message: error instanceof Error ? error.message : 'directory publish failed'
				})
			);
			await this.recordAudit(db, {
				operator: input.operator,
				reason,
				operation: input.command.action,
				durableObjectId: input.durableObjectId,
				previous: null,
				next: null,
				acknowledged: false
			});
			return { room: current, roomPolicy: null, error: 'Room did not accept the change' };
		}

		if (!result.ok) {
			await this.recordAudit(db, {
				operator: input.operator,
				reason,
				operation: input.command.action,
				durableObjectId: input.durableObjectId,
				previous: publicSettings(policySettings(result.before)),
				next: null,
				acknowledged: false
			});
			return { room: current, roomPolicy: result.before, error: result.error };
		}

		let listError: string | null = null;
		if (input.command.action === 'suspend' || input.command.action === 'resume') {
			const mirrored = await mirrorDirectorySuspension(db, input.durableObjectId, result.after.suspended);
			listError = directoryListMirrorError(mirrored);
		}
		await this.recordAudit(db, {
			operator: input.operator,
			reason,
			operation: input.command.action,
			durableObjectId: input.durableObjectId,
			previous: publicSettings(policySettings(result.before)),
			next: publicSettings(policySettings(result.after)),
			acknowledged: true
		});
		return {
			room: await getDirectoryRoom(db, input.durableObjectId),
			roomPolicy: result.after,
			...(listError ? { error: listError } : {})
		};
	}

	async destroyRoom(input: {
		durableObjectId: string;
		operator: string;
		reason: string;
		eventName: string;
		syncedAt: number;
	}): Promise<RoomInspection> {
		const db = this.directory();
		if (!db) {
			return { room: null, roomPolicy: null, error: 'Directory is not configured' };
		}
		const current = await getDirectoryRoom(db, input.durableObjectId);
		const refusal = roomDestructionError(current, input);
		if (refusal || !current) {
			return { room: current, roomPolicy: null, error: refusal ?? 'This room is not in the directory' };
		}
		const reason = input.reason.trim();
		const auditId = await insertDirectoryAudit(db, {
			at: Date.now(),
			operator: input.operator,
			reason,
			operation: 'destroy',
			durableObjectId: input.durableObjectId,
			previous: publicSettings({ suspended: current.suspended, deleting: true }),
			next: null,
			acknowledged: false
		});
		try {
			const namespace = this.env.WEBSOCKET_HIBERNATION_SERVER;
			await namespace.get(namespace.idFromString(input.durableObjectId)).destroyRoom(auditId, current.deleting);
		} catch (error) {
			logDirectoryReadFailure(error);
			const message = error instanceof Error ? error.message : '';
			return {
				room: await getDirectoryRoom(db, input.durableObjectId),
				roomPolicy: null,
				error: message === LIVE_ROOM_NOT_SUSPENDED ? message : 'Room did not accept the change'
			};
		}
		return { room: await getDirectoryRoom(db, input.durableObjectId), roomPolicy: null, pendingDestruction: true };
	}

	private async recordAudit(db: DirectoryDatabase, row: Omit<DirectoryAuditInput, 'at'>): Promise<void> {
		await insertDirectoryAudit(db, { at: Date.now(), ...row });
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
		if (applied.failed) {
			return { configured: true, read: applied.read, skipped: applied.skipped, done: false, error: 'Backfill failed' };
		}
		await writeBackfillState(db, applied.state);
		return { configured: true, read: applied.read, skipped: applied.skipped, done: applied.state.done };
	}

	private directory(): DirectoryDatabase | null {
		if (!this.env.ROOM_DIRECTORY) {
			return null;
		}
		return drizzle(this.env.ROOM_DIRECTORY, { schema: directorySchema });
	}

	private async syncStoredRoom(durableObjectId: string): Promise<boolean> {
		const namespace = this.env.WEBSOCKET_HIBERNATION_SERVER;
		return namespace.get(namespace.idFromString(durableObjectId)).syncDirectory();
	}
}

function unreadPolicy(): GlobalPolicyResult {
	return { policy: { roomCreation: true, photoUploads: true }, error: 'Could not read the switches', unavailable: true };
}

function logDirectoryReadFailure(error: unknown): void {
	console.error(
		JSON.stringify({
			event: 'room_directory_publish_failed',
			message: error instanceof Error ? error.message : 'directory publish failed'
		})
	);
}

function policySettings(snapshot: RoomPolicyState): { suspended: boolean; cap: number; refill: number } {
	return { suspended: snapshot.suspended, cap: snapshot.cap, refill: snapshot.refill };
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
