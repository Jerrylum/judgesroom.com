/** One directory change. Values are public settings, not room contents. */
export type DirectoryAuditRecord = {
	id: number;
	at: number;
	operator: string;
	reason: string;
	operation: string;
	durableObjectId: string | null;
	previous: string | null;
	next: string | null;
	acknowledged: boolean;
};
