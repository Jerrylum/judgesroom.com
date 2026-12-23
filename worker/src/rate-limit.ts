import type { RoomPolicyCommand, RoomPolicyResult, RoomPolicyState } from './directory/policy-types';

export type { RoomPolicyCommand, RoomPolicyResult, RoomPolicyState } from './directory/policy-types';

/**
 * Room credit budget.
 * 1 row read = 1 credit. 1 row write = 1,000 credits.
 * 1 room API request, media request, or WebSocket upgrade = 200 credits.
 * 1 incoming WebSocket message = 50 credits.
 * A room holds 1,800,000 credits and refills 300,000 every 10 seconds, up to that cap.
 * The next request is refused only when the balance is already empty. The request that spends
 * the last of it still commits. Up to 300,000 credits of unsaved spend can be forgotten on hibernation.
 */

export const TOO_MANY_REQUESTS = 'TOO_MANY_REQUESTS';

export const ROW_READ_CREDITS = 1;
export const ROW_WRITE_CREDITS = 1_000;
export const REQUEST_CREDITS = 200;
export const WEBSOCKET_MESSAGE_CREDITS = 50;
export const CREDIT_CAP = 1_800_000;
export const CREDIT_REFILL = 300_000;
export const CREDIT_BUCKET_MS = 10_000;
export const CREDIT_WARN = 1_000_000;
/** Storage key for the balance. The meter does not charge reads or writes of this key. */
export const CREDIT_BUDGET_KEY = 'credit-budget';
export const ROOM_SUSPENDED_REASON = 'Room suspended';

const BUDGET_MESSAGE = 'Too Many Requests';
const INVALID_BUDGET = 'Cap and refill must be positive integers, and refill cannot exceed the cap.';

/** Stored balance. Missing policy fields keep the defaults: not suspended, cap 1,800,000, refill 300,000. */
export type CreditBalance = {
	balance: number;
	asOf: number;
	suspended?: boolean;
	cap?: number;
	refill?: number;
};

/** Credits subtracted for one statement, and the balance after that subtraction. */
export type CreditCharge = {
	credits: number;
	rowsRead: number;
	rowsWritten: number;
	/** Room API requests, media requests, and WebSocket upgrades. */
	requests: number;
	/** Incoming WebSocket messages. */
	websocketMessages: number;
	balance: number;
	cap: number;
	refill: number;
	/** True only for the charge that crosses from a positive balance to empty. */
	exhausted: boolean;
};

export type CreditObserver = (charge: CreditCharge) => void;

export class RoomCreditBudget {
	private balance = CREDIT_CAP;
	private asOf: number | null = null;
	private unsavedSpend = 0;
	private dirty = false;
	private forceWrite = false;
	private warned = false;
	private suspended = false;
	private cap = CREDIT_CAP;
	private refillAmount = CREDIT_REFILL;
	private roomId: string;

	constructor(
		fallbackId: string,
		private now: () => number = Date.now
	) {
		this.roomId = fallbackId;
	}

	setRoomId(roomId: string): void {
		if (roomId) {
			this.roomId = roomId;
		}
	}

	/** Credits still available after refill. */
	balanceCredits(now = this.now()): number {
		this.refill(now);
		return this.balance;
	}

	/** True when the balance is already empty. The charge that spends the last credit does not throw. */
	isExhausted(now = this.now()): boolean {
		this.refill(now);
		return this.balance <= 0;
	}

	isSuspended(now = this.now()): boolean {
		this.refill(now);
		return this.suspended;
	}

	/** Refill at the current rate, then return the room policy and balance. */
	policyState(now = this.now()): RoomPolicyState {
		return {
			suspended: this.isSuspended(now),
			cap: this.cap,
			refill: this.refillAmount,
			balance: this.balanceCredits(now)
		};
	}

	/**
	 * Apply an operator command. Elapsed time refills at the rate that was already active.
	 * The balance is then clamped to the new cap. A negative balance stays negative.
	 */
	applyPolicy(command: RoomPolicyCommand, now = this.now()): { ok: true } | { ok: false; error: string } {
		if (command.action === 'budget' && !validBudget(command.cap, command.refill)) {
			return { ok: false, error: INVALID_BUDGET };
		}

		this.refill(now);
		if (this.asOf === null) {
			this.asOf = now;
		}

		if (command.action === 'suspend') {
			this.suspended = true;
		} else if (command.action === 'resume') {
			this.suspended = false;
		} else if (command.action === 'reset') {
			this.cap = CREDIT_CAP;
			this.refillAmount = CREDIT_REFILL;
		} else if (command.action === 'budget') {
			this.cap = command.cap;
			this.refillAmount = command.refill;
		}

		if (this.balance > this.cap) {
			this.balance = this.cap;
		}
		this.forceWrite = true;
		return { ok: true };
	}

	/**
	 * Subtract one statement's Cloudflare counters from the balance.
	 * Does not throw. A statement that passes zero still commits; the next user request is refused.
	 */
	chargeRows(rowsRead: number, rowsWritten: number, now = this.now()): CreditCharge {
		const read = normalizeCount(rowsRead);
		const written = normalizeCount(rowsWritten);
		return this.applyCharge(read * ROW_READ_CREDITS + written * ROW_WRITE_CREDITS, read, written, 0, 0, now);
	}

	/** Charge one room API request, media request, or WebSocket upgrade. */
	chargeRequest(now = this.now()): CreditCharge {
		return this.applyCharge(REQUEST_CREDITS, 0, 0, 1, 0, now);
	}

	/** Charge one incoming WebSocket message that woke this object. */
	chargeWebSocketMessage(now = this.now()): CreditCharge {
		return this.applyCharge(WEBSOCKET_MESSAGE_CREDITS, 0, 0, 0, 1, now);
	}

	/**
	 * Subtract credits from the balance.
	 * Does not throw. A charge that passes zero still commits; the next user request is refused.
	 */
	private applyCharge(
		credits: number,
		rowsRead: number,
		rowsWritten: number,
		requests: number,
		websocketMessages: number,
		now: number
	): CreditCharge {
		if (credits === 0) {
			return this.chargeResult(0, 0, 0, 0, 0, false);
		}

		this.refill(now);
		if (this.asOf === null) {
			this.asOf = now;
		}
		const before = this.balance;
		this.balance -= credits;
		this.unsavedSpend += credits;
		if (this.unsavedSpend >= CREDIT_REFILL || this.balance <= 0) {
			this.dirty = true;
		}

		const warnBalance = this.cap - CREDIT_WARN;
		if (!this.warned && before > warnBalance && this.balance <= warnBalance) {
			this.warned = true;
			console.log(
				JSON.stringify({
					event: 'room_credit_budget',
					level: 'warn',
					roomId: this.roomId,
					balance: this.balance
				})
			);
		}
		return this.chargeResult(credits, rowsRead, rowsWritten, requests, websocketMessages, before > 0 && this.balance <= 0);
	}

	private chargeResult(
		credits: number,
		rowsRead: number,
		rowsWritten: number,
		requests: number,
		websocketMessages: number,
		exhausted: boolean
	): CreditCharge {
		return {
			credits,
			rowsRead,
			rowsWritten,
			requests,
			websocketMessages,
			balance: this.balance,
			cap: this.cap,
			refill: this.refillAmount,
			exhausted
		};
	}

	/** Replace the in-memory balance with the stored row, then refill it to `now`. No row means a full balance. */
	restore(stored: CreditBalance | null, now = this.now()): void {
		this.cap = storedCap(stored?.cap);
		this.refillAmount = storedRefill(stored?.refill, this.cap);
		this.suspended = stored?.suspended === true;
		this.balance = stored?.balance ?? CREDIT_CAP;
		this.asOf = stored?.asOf ?? null;
		this.unsavedSpend = 0;
		this.dirty = false;
		this.forceWrite = false;
		this.refill(now);
	}

	/** Balance that still needs a storage write. */
	peekDebt(): CreditBalance | null {
		if ((!this.dirty && !this.forceWrite) || this.asOf === null) {
			return null;
		}
		return {
			balance: this.balance,
			asOf: this.asOf,
			suspended: this.suspended,
			cap: this.cap,
			refill: this.refillAmount
		};
	}

	/** Clear the pending write after storage accepts this snapshot. */
	acknowledgeDebt(saved: CreditBalance): void {
		if (
			this.balance === saved.balance &&
			this.asOf === saved.asOf &&
			this.suspended === (saved.suspended === true) &&
			this.cap === storedCap(saved.cap) &&
			this.refillAmount === storedRefill(saved.refill, this.cap)
		) {
			this.dirty = false;
			this.unsavedSpend = 0;
			this.forceWrite = false;
		}
	}

	private refill(now: number): void {
		if (this.asOf === null) {
			return;
		}
		const elapsed = Math.floor((now - this.asOf) / CREDIT_BUCKET_MS);
		if (elapsed <= 0) {
			return;
		}
		this.balance = Math.min(this.cap, this.balance + elapsed * this.refillAmount);
		this.asOf += elapsed * CREDIT_BUCKET_MS;
		if (this.balance > this.cap - CREDIT_WARN) {
			this.warned = false;
		}
	}
}

function validBudget(cap: number, refill: number): boolean {
	return Number.isSafeInteger(cap) && Number.isSafeInteger(refill) && cap > 0 && refill > 0 && refill <= cap;
}

function storedCap(value: number | undefined): number {
	if (value === undefined || !Number.isSafeInteger(value) || value <= 0) {
		return CREDIT_CAP;
	}
	return value;
}

function storedRefill(value: number | undefined, cap: number): number {
	if (value === undefined || !Number.isSafeInteger(value) || value <= 0 || value > cap) {
		return Math.min(CREDIT_REFILL, cap);
	}
	return value;
}

function normalizeCount(value: number): number {
	if (!Number.isFinite(value) || value <= 0) {
		return 0;
	}
	return Math.floor(value);
}

export function parseCreditDebt(value: unknown): CreditBalance | null {
	if (!value || typeof value !== 'object') {
		return null;
	}
	const balance = (value as { balance?: unknown }).balance;
	const asOf = (value as { asOf?: unknown }).asOf;
	if (typeof balance !== 'number' || typeof asOf !== 'number') {
		return null;
	}
	if (!Number.isFinite(balance) || !Number.isFinite(asOf)) {
		return null;
	}
	const parsed: CreditBalance = { balance: Math.floor(balance), asOf };
	const record = value as { suspended?: unknown; cap?: unknown; refill?: unknown };
	if (record.suspended === true) {
		parsed.suspended = true;
	}
	if (typeof record.cap === 'number' && Number.isSafeInteger(record.cap) && record.cap > 0) {
		parsed.cap = record.cap;
	}
	if (typeof record.refill === 'number' && Number.isSafeInteger(record.refill) && record.refill > 0) {
		parsed.refill = record.refill;
	}
	return parsed;
}

export async function loadCreditDebt(storage: DurableObjectStorage, budget: RoomCreditBudget, now = Date.now()): Promise<void> {
	const stored = await storage.get(CREDIT_BUDGET_KEY);
	budget.restore(parseCreditDebt(stored), now);
}

/** Write the balance when unsaved spend reaches 300,000, or when it is empty. A smaller drop writes nothing. */
export async function saveCreditDebt(storage: DurableObjectStorage, budget: RoomCreditBudget): Promise<void> {
	await Promise.resolve();
	const debt = budget.peekDebt();
	if (!debt) {
		return;
	}
	await storage.put(CREDIT_BUDGET_KEY, debt);
	budget.acknowledgeDebt(debt);
}

function rememberRoomId(budget: RoomCreditBudget, value: unknown): void {
	if (!value || typeof value !== 'object' || !('roomId' in value)) {
		return;
	}
	const roomId = (value as { roomId?: unknown }).roomId;
	if (typeof roomId === 'string') {
		budget.setRoomId(roomId);
	}
}

/**
 * Charge `sql.exec` from the cursor's final `rowsRead` / `rowsWritten`.
 * Drizzle's `run()` discards the cursor, and a SELECT's `rowsRead` is final only after the cursor is consumed.
 * Both happen synchronously, so a microtask sees the counters Cloudflare bills.
 * `get` / `put` are billed as hidden-table rows and are charged as one row each.
 * `setAlarm` is not charged: room cleanup has to be able to schedule itself.
 * The balance key is the budget's own bookkeeping and is not charged.
 */
export function meterDurableObjectStorage(
	storage: DurableObjectStorage,
	budget: RoomCreditBudget,
	observe?: CreditObserver
): DurableObjectStorage {
	const report = (charge: CreditCharge): void => {
		if (charge.credits <= 0 || !observe) {
			return;
		}
		try {
			observe(charge);
		} catch (error) {
			console.error(
				JSON.stringify({
					event: 'room_activity_write_failed',
					message: error instanceof Error ? error.message : 'activity write failed'
				})
			);
		}
	};
	const sql = new Proxy(storage.sql, {
		get(target, prop, receiver) {
			if (prop !== 'exec') {
				const value = Reflect.get(target, prop, receiver);
				return typeof value === 'function' ? value.bind(target) : value;
			}
			return (query: string, ...bindings: unknown[]) => {
				const cursor = target.exec(query, ...bindings);
				let charged = false;
				queueMicrotask(() => {
					if (charged) {
						return;
					}
					charged = true;
					report(budget.chargeRows(cursor.rowsRead, cursor.rowsWritten));
				});
				return cursor;
			};
		}
	});

	return new Proxy(storage, {
		get(target, prop, receiver) {
			if (prop === 'sql') {
				return sql;
			}
			if (prop === 'get') {
				return (key: string | string[], options?: DurableObjectGetOptions) => {
					if (key !== CREDIT_BUDGET_KEY) {
						report(budget.chargeRows(Array.isArray(key) ? Math.max(1, key.length) : 1, 0));
					}
					const result = target.get(key as string, options);
					if (key !== 'wrpc-data') {
						return result;
					}
					return Promise.resolve(result).then((value) => {
						rememberRoomId(budget, value);
						return value;
					});
				};
			}
			if (prop === 'put') {
				return (key: string | Record<string, unknown>, value?: unknown, options?: DurableObjectPutOptions) => {
					if (key !== CREDIT_BUDGET_KEY) {
						const writes = typeof key === 'string' ? 1 : Math.max(1, Object.keys(key).length);
						report(budget.chargeRows(0, writes));
					}
					if (typeof key === 'string') {
						return target.put(key, value, options);
					}
					return target.put(key, value as DurableObjectPutOptions | undefined);
				};
			}
			const value = Reflect.get(target, prop, receiver);
			return typeof value === 'function' ? value.bind(target) : value;
		}
	});
}

export function roomBudgetExceededResponse(): Response {
	return new Response(BUDGET_MESSAGE, { status: 429 });
}

export function roomSuspendedResponse(): Response {
	return new Response(ROOM_SUSPENDED_REASON, { status: 403 });
}

/** wrpc error for a procedure that arrives after the room balance is empty. */
export const budgetExceededWebSocketResponse = JSON.stringify({
	kind: 'response',
	id: 'unknown',
	result: {
		type: 'error',
		error: { message: BUDGET_MESSAGE, code: TOO_MANY_REQUESTS }
	}
});

/** What to do with one WebSocket message when the room balance is already empty. */
export type WebSocketBudgetDecision = 'allow' | 'drop' | 'reply';

/**
 * Decide how to handle a message once the balance is empty.
 * Ping, pong, in-flight responses, and unreadable frames are allowed through.
 * A procedure is `reply`. A notification is `drop`. This function does not write to the socket.
 */
export function webSocketBudgetDecision(raw: string): WebSocketBudgetDecision {
	let message: unknown;
	try {
		message = JSON.parse(raw);
	} catch {
		return 'allow';
	}
	if (!message || typeof message !== 'object') {
		return 'allow';
	}
	const kind = (message as { kind?: unknown }).kind;
	if (kind === 'ping' || kind === 'pong' || kind === 'response') {
		return 'allow';
	}
	if (kind === 'request') {
		return 'reply';
	}
	if (kind === 'notification') {
		return 'drop';
	}
	return 'allow';
}
