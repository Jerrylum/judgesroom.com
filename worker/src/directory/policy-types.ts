export type GlobalPolicy = {
	roomCreation: boolean;
	photoUploads: boolean;
};

/** The room's suspension, credit rates, and balance. */
export type RoomPolicyState = {
	suspended: boolean;
	cap: number;
	refill: number;
	balance: number;
};

/** One operator instruction for that room. */
export type RoomPolicyCommand =
	| { action: 'suspend' }
	| { action: 'resume' }
	| { action: 'reset' }
	| { action: 'budget'; cap: number; refill: number };

/** The room state before a command, and the state after when the room accepts it. */
export type RoomPolicyResult =
	| { ok: true; before: RoomPolicyState; after: RoomPolicyState }
	| { ok: false; error: string; before: RoomPolicyState };
