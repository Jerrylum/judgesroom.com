import { env } from 'cloudflare:workers';
import type { RoomDirectoryListItem } from '@judgesroom.com/worker/src/directory/list-item';

export async function load(): Promise<{ rooms: RoomDirectoryListItem[] }> {
	return { rooms: await env.ROOM_ADMIN.listRooms() };
}
