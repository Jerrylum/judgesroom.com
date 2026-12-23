import type { CreditCharge } from './rate-limit';

/** One Analytics Engine sample. The index is the Durable Object id, or `global` for a paused create. */
export type ActivityPoint =
	| { kind: 'activity'; index: string; sample: ActivitySample }
	| { kind: 'photo'; index: string; bytes: number }
	| { kind: 'create'; index: string }
	| { kind: 'policy'; index: string; cap: number; refill: number; suspended: boolean }
	| { kind: 'rejection'; count: number };

export type ActivitySample = {
	credits: number;
	rowsRead: number;
	rowsWritten: number;
	requests: number;
	websocketMessages: number;
	lowBalance: number;
	lastBalance: number;
	cap: number;
	refill: number;
	refusals: number;
	crossedEmpty: boolean;
};

export type ActivityBalance = {
	balance: number;
	cap: number;
	refill: number;
};

export type ActivityHold = (delayMs: number, flush: () => void) => void;

const WINDOW_MS = 10_000;
const GLOBAL_INDEX = 'global';

type OpenWindow = {
	startedAt: number;
	credits: number;
	rowsRead: number;
	rowsWritten: number;
	requests: number;
	websocketMessages: number;
	lowBalance: number | null;
	lastBalance: number | null;
	cap: number;
	refill: number;
	refusals: number;
	crossedEmpty: boolean;
};

/**
 * Coalesce charges and credit refusals for 10 seconds, then write one point.
 * The window stays in memory. A failed write does not change the credit balance.
 */
export class ActivityWindow {
	private current: OpenWindow | null = null;
	private scheduledFor: number | null = null;

	constructor(
		private readonly index: string,
		private readonly now: () => number,
		private writePoint: (point: ActivityPoint) => void,
		private hold: ActivityHold,
		private readonly mode: 'room' | 'rejection' = 'room'
	) {}

	setWrite(writePoint: (point: ActivityPoint) => void): void {
		this.writePoint = writePoint;
	}

	setHold(hold: ActivityHold): void {
		this.hold = hold;
	}

	noteCharge(charge: CreditCharge): void {
		if (charge.credits <= 0) {
			return;
		}
		try {
			const window = this.open();
			window.credits += charge.credits;
			window.rowsRead += charge.rowsRead;
			window.rowsWritten += charge.rowsWritten;
			window.requests += charge.requests;
			window.websocketMessages += charge.websocketMessages;
			this.observeBalance(window, charge.balance, charge.cap, charge.refill);
			if (charge.exhausted) {
				window.crossedEmpty = true;
			}
		} catch (error) {
			logActivityFailure(error);
		}
	}

	/** Count a refused request. It does not add credits. */
	noteRefusal(balance: ActivityBalance): void {
		try {
			const window = this.open();
			window.refusals += 1;
			this.observeBalance(window, balance.balance, balance.cap, balance.refill);
		} catch (error) {
			logActivityFailure(error);
		}
	}

	private open(): OpenWindow {
		const now = this.now();
		if (this.current && now < this.current.startedAt + WINDOW_MS) {
			return this.current;
		}
		if (this.current) {
			this.flush(this.current.startedAt);
		}
		this.current = {
			startedAt: now,
			credits: 0,
			rowsRead: 0,
			rowsWritten: 0,
			requests: 0,
			websocketMessages: 0,
			lowBalance: null,
			lastBalance: null,
			cap: 0,
			refill: 0,
			refusals: 0,
			crossedEmpty: false
		};
		this.schedule(now);
		return this.current;
	}

	private schedule(startedAt: number): void {
		if (this.scheduledFor === startedAt) {
			return;
		}
		this.scheduledFor = startedAt;
		try {
			this.hold(WINDOW_MS, () => this.flush(startedAt));
		} catch (error) {
			this.scheduledFor = null;
			logActivityFailure(error);
		}
	}

	private flush(startedAt: number): void {
		if (this.current?.startedAt !== startedAt) {
			return;
		}
		const window = this.current;
		this.current = null;
		this.scheduledFor = null;
		if (window.lowBalance === null || window.lastBalance === null) {
			return;
		}
		try {
			if (this.mode === 'rejection') {
				if (window.refusals > 0) {
					this.writePoint({ kind: 'rejection', count: window.refusals });
				}
				return;
			}
			this.writePoint({
				kind: 'activity',
				index: this.index,
				sample: {
					credits: window.credits,
					rowsRead: window.rowsRead,
					rowsWritten: window.rowsWritten,
					requests: window.requests,
					websocketMessages: window.websocketMessages,
					lowBalance: window.lowBalance,
					lastBalance: window.lastBalance,
					cap: window.cap,
					refill: window.refill,
					refusals: window.refusals,
					crossedEmpty: window.crossedEmpty
				}
			});
		} catch (error) {
			logActivityFailure(error);
		}
	}

	private observeBalance(window: OpenWindow, balance: number, cap: number, refill: number): void {
		window.lowBalance = window.lowBalance === null ? balance : Math.min(window.lowBalance, balance);
		window.lastBalance = balance;
		window.cap = cap;
		window.refill = refill;
	}
}

/** Write one point. A missing binding or a thrown write is ignored. */
export function writeActivityPoint(dataset: AnalyticsEngineDataset | undefined, point: ActivityPoint): void {
	if (!dataset) {
		return;
	}
	try {
		dataset.writeDataPoint(toDataPoint(point));
	} catch (error) {
		logActivityFailure(error);
	}
}

let pausedCreation: ActivityWindow | null = null;

/** Count a paused POST /rooms on this isolate. The request never reaches a room. */
export function notePausedRoomCreation(
	ctx: { waitUntil(promise: Promise<unknown>): void },
	dataset: AnalyticsEngineDataset | undefined
): void {
	const hold: ActivityHold = (delay, flush) => {
		ctx.waitUntil(
			scheduler.wait(delay).then(() => {
				flush();
			})
		);
	};
	if (!pausedCreation) {
		pausedCreation = new ActivityWindow(
			GLOBAL_INDEX,
			() => Date.now(),
			(point) => writeActivityPoint(dataset, point),
			hold,
			'rejection'
		);
	} else {
		pausedCreation.setWrite((point) => writeActivityPoint(dataset, point));
		pausedCreation.setHold(hold);
	}
	pausedCreation.noteRefusal({ balance: 0, cap: 0, refill: 0 });
}

function toDataPoint(point: ActivityPoint): AnalyticsEngineDataPoint {
	switch (point.kind) {
		case 'activity':
			return {
				indexes: [point.index],
				blobs: ['activity'],
				doubles: [
					point.sample.credits,
					point.sample.rowsRead,
					point.sample.rowsWritten,
					point.sample.lowBalance,
					point.sample.lastBalance,
					point.sample.cap,
					point.sample.refill,
					point.sample.refusals,
					point.sample.crossedEmpty ? 1 : 0,
					point.sample.requests,
					point.sample.websocketMessages
				]
			};
		case 'photo':
			return { indexes: [point.index], blobs: ['photo'], doubles: [point.bytes] };
		case 'create':
			return { indexes: [point.index], blobs: ['create'], doubles: [1] };
		case 'policy':
			return { indexes: [point.index], blobs: ['policy'], doubles: [point.cap, point.refill, point.suspended ? 1 : 0] };
		case 'rejection':
			return { indexes: [GLOBAL_INDEX], blobs: ['rejection'], doubles: [point.count] };
	}
}

function logActivityFailure(error: unknown): void {
	console.error(
		JSON.stringify({
			event: 'room_activity_write_failed',
			message: error instanceof Error ? error.message : 'activity write failed'
		})
	);
}
