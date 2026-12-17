/** Fields the control room is allowed to read. */
export type RoomDirectoryListItem = {
	durableObjectId: string;
	roomId: string | null;
	eventName: string;
	program: string;
	sku: string | null;
	divisionId: number | null;
	judgeCount: number;
	teamCount: number;
	suspended: boolean;
	deleting: boolean;
	createdAt: number | null;
	updatedAt: number | null;
	syncedAt: number;
};
