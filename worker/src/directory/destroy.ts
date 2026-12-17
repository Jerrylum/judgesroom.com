import { photoCacheTag, roomPhotoCacheTag } from '../media/constants';
import type { RoomDirectoryListItem } from './list-item';

/** Delete stored photos and purge their cache tags. A missing public room id still deletes the objects. */
export async function purgeDestroyedPhotos(input: {
	roomId: string | null;
	photoIds: readonly string[];
	deletePhotos: (ids: string[]) => Promise<void>;
	purgeTags: (tags: string[]) => Promise<void>;
}): Promise<void> {
	if (input.photoIds.length > 0) {
		await input.deletePhotos([...input.photoIds]);
		await input.purgeTags(input.photoIds.map((photoId) => photoCacheTag(photoId)));
	}
	if (input.roomId) {
		await input.purgeTags([roomPhotoCacheTag(input.roomId)]);
	}
}

/** Remove the directory row only after storage deletion resolves. */
export async function wipeDestroyedRoom(input: {
	wait: () => Promise<void>;
	deleteAll: () => Promise<void>;
	removeDirectory: () => Promise<boolean>;
}): Promise<void> {
	await input.wait();
	await input.deleteAll();
	const removed = await input.removeDirectory();
	if (!removed) {
		throw new Error('directory delete failed');
	}
}

/** Blank reason, or a confirmation that does not match the directory row. A deleting room can be retried. */
export function roomDestructionError(
	room: RoomDirectoryListItem | null,
	input: { reason: string; eventName: string; syncedAt: number }
): string | null {
	if (!room) {
		return 'This room is not in the directory';
	}
	if (!input.reason.trim()) {
		return 'A reason is required';
	}
	return refuseRoomDestruction(room, input);
}

export const LIVE_ROOM_NOT_SUSPENDED = 'Suspend the room before destroying it';

export const ROOM_BEING_DELETED = 'This room is being deleted';

/** Policy changes wait until deletion has finished or failed visibly in the directory. */
export function refuseRoomPolicyChange(room: RoomDirectoryListItem | null): string | null {
	if (!room) {
		return 'This room is not in the directory';
	}
	if (room.deleting) {
		return ROOM_BEING_DELETED;
	}
	return null;
}

/** A destruction that has already been accepted rejects later credit and suspension commands. */
export function refusePolicyDuringDestruction(destructionInProgress: boolean): string | null {
	return destructionInProgress ? ROOM_BEING_DELETED : null;
}

/** A stored room must be suspended on the room itself. A deletion that has already started can be retried. */
export function refuseLiveDestruction(input: { storageExists: boolean; retry: boolean; suspended: boolean }): string | null {
	if (!input.storageExists || input.retry) {
		return null;
	}
	if (!input.suspended) {
		return LIVE_ROOM_NOT_SUSPENDED;
	}
	return null;
}

/** A room that is already deleting can be retried. Otherwise it must still match the page the operator confirmed. */
export function refuseRoomDestruction(room: RoomDirectoryListItem, input: { eventName: string; syncedAt: number }): string | null {
	if (room.deleting) {
		return null;
	}
	if (!room.suspended) {
		return 'Suspend the room before destroying it';
	}
	if (input.eventName.trim() !== room.eventName) {
		return 'Type the event name to confirm';
	}
	if (input.syncedAt !== room.syncedAt) {
		return 'This room changed. Reload and confirm the current event';
	}
	return null;
}
