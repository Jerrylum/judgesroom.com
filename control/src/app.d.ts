import type { RoomDirectoryListItem } from '@judgesroom.com/worker/src/directory/list-item';

declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		interface PageData {
			rooms: RoomDirectoryListItem[];
		}
		// interface PageState {}
		// interface Platform {}
	}

	interface RoomAdminBinding {
		listRooms(): Promise<RoomDirectoryListItem[]>;
	}

	interface Env {
		ROOM_ADMIN: RoomAdminBinding;
		CONTROL_ACCESS?: string;
		ACCESS_TEAM_DOMAIN?: string;
		ACCESS_AUD?: string;
	}
}

export {};
