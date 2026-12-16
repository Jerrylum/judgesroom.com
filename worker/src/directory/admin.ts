import { WorkerEntrypoint } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { rooms } from '../../directory/schema';
import { listDirectoryRooms, type RoomDirectoryListItem } from './directory';

const directorySchema = { rooms };

/** Private entrypoint for the control room. Not routed on judgesroom.com. */
export class RoomAdmin extends WorkerEntrypoint<Env> {
	async listRooms(): Promise<RoomDirectoryListItem[]> {
		if (!this.env.ROOM_DIRECTORY) {
			return [];
		}
		return listDirectoryRooms(drizzle(this.env.ROOM_DIRECTORY, { schema: directorySchema }));
	}
}
