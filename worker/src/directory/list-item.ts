/** Fields the control room is allowed to read. Creation-time snapshot only. */
export type RoomDirectoryListItem = {
	durableObjectId: string;
	roomId: string;
	eventName: string;
	program: string;
	sku: string | null;
	divisionId: number | null;
	judgeCount: number;
	teamCount: number;
	createdAt: number;
};
