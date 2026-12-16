import { env } from 'cloudflare:workers';
import type { RoomDirectoryListItem } from '@judgesroom.com/worker/src/directory/list-item';

export async function load({ params }): Promise<{ room: RoomDirectoryListItem | null }> {
	return { room: await env.ROOM_ADMIN.getRoom(params.durableObjectId) };
}

export const actions = {
	default: async ({ params }) => {
		return { room: await env.ROOM_ADMIN.refreshRoom(params.durableObjectId) };
	}
};
