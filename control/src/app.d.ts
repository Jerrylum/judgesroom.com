import type { RoomDirectoryListItem } from '@judgesroom.com/worker/src/directory/list-item';

declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		interface PageData {
			rooms?: RoomDirectoryListItem[];
			room?: RoomDirectoryListItem | null;
		}
		// interface PageState {}
		// interface Platform {}
	}

	interface BackfillPageResult {
		configured: boolean;
		read: number;
		skipped: number;
		done: boolean;
		error?: string;
	}

	interface RoomAdminBinding {
		listRooms(): Promise<RoomDirectoryListItem[]>;
		getRoom(durableObjectId: string): Promise<RoomDirectoryListItem | null>;
		refreshRoom(durableObjectId: string): Promise<RoomDirectoryListItem | null>;
		backfillPage(): Promise<BackfillPageResult>;
	}

	interface Env {
		ROOM_ADMIN: RoomAdminBinding;
		CONTROL_ACCESS?: string;
		ACCESS_TEAM_DOMAIN?: string;
		ACCESS_AUD?: string;
	}
}

export {};
