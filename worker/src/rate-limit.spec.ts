import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/durable-sqlite';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	CREDIT_BUCKET_MS,
	CREDIT_BUDGET_KEY,
	CREDIT_CAP,
	CREDIT_REFILL,
	CREDIT_WARN,
	REQUEST_CREDITS,
	ROW_WRITE_CREDITS,
	WEBSOCKET_MESSAGE_CREDITS,
	ROOM_SUSPENDED_REASON,
	RoomCreditBudget,
	TOO_MANY_REQUESTS,
	loadCreditDebt,
	meterDurableObjectStorage,
	budgetExceededWebSocketResponse,
	webSocketBudgetDecision,
	roomBudgetExceededResponse,
	saveCreditDebt
} from './rate-limit';

const items = sqliteTable('items', {
	id: integer('id').primaryKey(),
	name: text('name').notNull()
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('RoomCreditBudget', () => {
	it('reports the statement cost after a refill, not the balance change', () => {
		let now = 0;
		const budget = new RoomCreditBudget('room-1', () => now);
		budget.chargeRows(0, 100);
		now += CREDIT_BUCKET_MS;
		const charge = budget.chargeRows(4, 2);
		const balanceBeforeRefill = CREDIT_CAP - 100 * ROW_WRITE_CREDITS;
		expect(charge.credits).toBe(4 + 2 * ROW_WRITE_CREDITS);
		expect(charge.requests).toBe(0);
		expect(charge.websocketMessages).toBe(0);
		expect(charge.balance).toBe(CREDIT_CAP - charge.credits);
		expect(balanceBeforeRefill - charge.balance).not.toBe(charge.credits);
		expect(charge.exhausted).toBe(false);
	});

	it('keeps a small charge on the balance without writing it', () => {
		const budget = new RoomCreditBudget('room-1', () => 1_000);
		budget.chargeRows(4, 2);
		expect(budget.balanceCredits()).toBe(CREDIT_CAP - (4 + 2 * ROW_WRITE_CREDITS));
		expect(budget.isExhausted()).toBe(false);
		expect(budget.peekDebt()).toBeNull();
	});

	it('leaves the remainder of a large create available for the next request', () => {
		const budget = new RoomCreditBudget('room-1', () => 5_000);
		budget.chargeRows(0, 1_500);
		expect(budget.balanceCredits()).toBe(CREDIT_CAP - 1_500_000);
		expect(budget.isExhausted()).toBe(false);

		budget.chargeRows(0, 100);
		expect(budget.balanceCredits()).toBe(CREDIT_CAP - 1_600_000);
		expect(budget.isExhausted()).toBe(false);

		expect(() => budget.chargeRows(0, (CREDIT_CAP - 1_600_000) / ROW_WRITE_CREDITS)).not.toThrow();
		expect(budget.balanceCredits()).toBe(0);
		expect(budget.isExhausted()).toBe(true);
	});

	it('keeps a 10,000-row write closed until refill covers the overshoot', () => {
		let now = 0;
		const budget = new RoomCreditBudget('room-1', () => now);
		budget.chargeRows(0, 10_000);
		expect(budget.balanceCredits()).toBe(CREDIT_CAP - 10_000 * ROW_WRITE_CREDITS);
		expect(budget.isExhausted()).toBe(true);

		now += 6 * CREDIT_BUCKET_MS;
		expect(budget.balanceCredits()).toBe(CREDIT_CAP - 10_000 * ROW_WRITE_CREDITS + 6 * CREDIT_REFILL);
		expect(budget.isExhausted()).toBe(true);

		now += 22 * CREDIT_BUCKET_MS;
		expect(budget.balanceCredits()).toBe(CREDIT_CAP - 10_000 * ROW_WRITE_CREDITS + 28 * CREDIT_REFILL);
		expect(budget.isExhausted()).toBe(false);
	});

	it('logs once when a million credits are spent, then again after refill', () => {
		let now = 0;
		const budget = new RoomCreditBudget('room-1', () => now);
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});

		budget.chargeRows(0, CREDIT_WARN / ROW_WRITE_CREDITS);
		budget.chargeRows(0, 1);

		expect(log).toHaveBeenCalledTimes(1);
		expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({
			event: 'room_credit_budget',
			level: 'warn',
			roomId: 'room-1',
			balance: CREDIT_CAP - CREDIT_WARN
		});

		now += CREDIT_BUCKET_MS;
		expect(budget.balanceCredits()).toBeGreaterThan(CREDIT_CAP - CREDIT_WARN);
		budget.chargeRows(0, CREDIT_WARN / ROW_WRITE_CREDITS);
		expect(log).toHaveBeenCalledTimes(2);
		log.mockRestore();
	});

	it('charges 200 for a room request and 50 for a WebSocket message', () => {
		const budget = new RoomCreditBudget('room-1', () => 1_000);
		const request = budget.chargeRequest();
		const message = budget.chargeWebSocketMessage();
		expect(request.credits).toBe(REQUEST_CREDITS);
		expect(request.rowsRead).toBe(0);
		expect(request.rowsWritten).toBe(0);
		expect(request.requests).toBe(1);
		expect(request.websocketMessages).toBe(0);
		expect(message.credits).toBe(WEBSOCKET_MESSAGE_CREDITS);
		expect(message.requests).toBe(0);
		expect(message.websocketMessages).toBe(1);
		expect(budget.balanceCredits()).toBe(CREDIT_CAP - REQUEST_CREDITS - WEBSOCKET_MESSAGE_CREDITS);
		expect(budget.isExhausted()).toBe(false);
	});

	it('lets the request that spends the last credits commit, then reports empty', () => {
		const budget = new RoomCreditBudget('room-1', () => 1_000);
		budget.restore({ balance: 40, asOf: 1_000 }, 1_000);
		const charge = budget.chargeWebSocketMessage();
		expect(charge.credits).toBe(WEBSOCKET_MESSAGE_CREDITS);
		expect(charge.exhausted).toBe(true);
		expect(budget.balanceCredits()).toBe(40 - WEBSOCKET_MESSAGE_CREDITS);
		expect(budget.isExhausted()).toBe(true);
	});

	it('restores a negative balance into a new instance', () => {
		let now = 0;
		const budget = new RoomCreditBudget('room-1', () => now);
		budget.chargeRows(0, 10_000);
		const saved = budget.peekDebt();

		now += 6 * CREDIT_BUCKET_MS;
		const revived = new RoomCreditBudget('room-1', () => now);
		revived.restore(saved, now);
		expect(revived.balanceCredits()).toBe(CREDIT_CAP - 10_000 * ROW_WRITE_CREDITS + 6 * CREDIT_REFILL);
		expect(revived.isExhausted()).toBe(true);
		expect(revived.peekDebt()).toBeNull();
	});
});

describe('credit balance storage', () => {
	it('writes the debt row once and does not charge that bookkeeping key', async () => {
		let now = 1_000;
		const budget = new RoomCreditBudget('room-1', () => now);
		const rows = new Map<string, unknown>();
		let puts = 0;
		const storage = {
			async get(key: string) {
				return rows.get(key);
			},
			async put(key: string, value: unknown) {
				puts += 1;
				rows.set(key, value);
			}
		} as unknown as DurableObjectStorage;

		budget.chargeRows(0, 10);
		await saveCreditDebt(storage, budget);
		expect(rows.has(CREDIT_BUDGET_KEY)).toBe(false);

		budget.chargeRows(0, CREDIT_REFILL / ROW_WRITE_CREDITS);
		await saveCreditDebt(storage, budget);
		await saveCreditDebt(storage, budget);
		expect(puts).toBe(1);
		expect(rows.get(CREDIT_BUDGET_KEY)).toEqual({
			balance: CREDIT_CAP - 10 * ROW_WRITE_CREDITS - CREDIT_REFILL,
			asOf: 1_000,
			suspended: false,
			cap: CREDIT_CAP,
			refill: CREDIT_REFILL
		});

		now += CREDIT_BUCKET_MS * 2;
		const revived = new RoomCreditBudget('room-1', () => now);
		await loadCreditDebt(storage, revived, now);
		expect(revived.balanceCredits()).toBe(CREDIT_CAP);
		expect(revived.isExhausted()).toBe(false);
	});
});

describe('meterDurableObjectStorage', () => {
	it('keeps the balance when the activity observer throws', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const budget = new RoomCreditBudget('do-id', () => 1);
		const storage = {
			sql: {
				exec: () => {
					throw new Error('unused');
				}
			},
			async get() {
				return undefined;
			},
			async put() {},
			async setAlarm() {}
		} as unknown as DurableObjectStorage;
		const metered = meterDurableObjectStorage(storage, budget, () => {
			throw new Error('down');
		});
		await metered.get('notes');
		expect(budget.balanceCredits()).toBe(CREDIT_CAP - 1);
		error.mockRestore();
	});

	it('charges one hidden-table row for get and put, skips setAlarm, and keeps the room id', async () => {
		const budget = new RoomCreditBudget('do-id', () => 1);
		const storage = {
			sql: {
				exec: () => {
					throw new Error('unused');
				}
			},
			async get(key: string) {
				return key === 'wrpc-data' ? { roomId: 'ROOM1' } : undefined;
			},
			async put() {},
			async setAlarm() {}
		} as unknown as DurableObjectStorage;
		const metered = meterDurableObjectStorage(storage, budget);
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});

		await metered.get('wrpc-data');
		await metered.put('wrpc-data', { roomId: 'ROOM1' });
		await metered.put(CREDIT_BUDGET_KEY, { excess: 1, asOf: 1 });
		await metered.get(CREDIT_BUDGET_KEY);
		await metered.setAlarm(123);
		expect(budget.balanceCredits()).toBe(CREDIT_CAP - (1 + ROW_WRITE_CREDITS));

		budget.chargeRows(0, CREDIT_WARN / ROW_WRITE_CREDITS);
		expect(JSON.parse(String(log.mock.calls[0]?.[0])).roomId).toBe('ROOM1');
		log.mockRestore();
	});

	it('replies to a procedure, drops a notification, and lets a ping through', () => {
		expect(webSocketBudgetDecision(JSON.stringify({ kind: 'ping' }))).toBe('allow');
		expect(webSocketBudgetDecision(JSON.stringify({ kind: 'request', id: 'req-1', type: 'query', path: 'team.getTeams' }))).toBe('reply');
		expect(JSON.parse(budgetExceededWebSocketResponse)).toEqual({
			kind: 'response',
			id: 'unknown',
			result: { type: 'error', error: { message: 'Too Many Requests', code: TOO_MANY_REQUESTS } }
		});

		expect(webSocketBudgetDecision(JSON.stringify({ kind: 'notification', path: 'team.touch' }))).toBe('drop');
		expect(roomBudgetExceededResponse().status).toBe(429);
	});
});

describe('Drizzle row metering', () => {
	let sqlite: Database.Database;

	afterEach(() => {
		sqlite?.close();
	});

	it('charges rowsWritten when Drizzle discards the cursor, then rowsRead from a select', async () => {
		sqlite = new Database(':memory:');
		sqlite.exec('CREATE TABLE items (id integer primary key, name text not null)');
		const budget = new RoomCreditBudget('room-1', () => 1);
		let cursorRead = false;
		const storage = {
			sql: {
				exec(query: string, ...bindings: unknown[]) {
					const statement = sqlite.prepare(query);
					const reading = /^\s*(select|with|pragma|explain)\b/i.test(query);
					const rows = reading ? (statement.all(...bindings) as Record<string, string | number | null>[]) : [];
					const written = reading ? 0 : statement.run(...bindings).changes;
					let index = 0;
					return {
						columnNames: rows[0] ? Object.keys(rows[0]) : [],
						get rowsRead() {
							return rows.length;
						},
						get rowsWritten() {
							return written;
						},
						next() {
							cursorRead = true;
							if (index >= rows.length) {
								return { done: true as const, value: undefined };
							}
							const value = rows[index];
							index += 1;
							return { done: false as const, value };
						},
						toArray() {
							cursorRead = true;
							const rest = rows.slice(index);
							index = rows.length;
							return rest;
						},
						one() {
							cursorRead = true;
							if (rows.length !== 1) {
								throw new Error('expected one row');
							}
							index = 1;
							return rows[0];
						},
						raw() {
							const values = rows.map((row) => Object.values(row));
							return {
								next() {
									cursorRead = true;
									return { done: true as const, value: undefined };
								},
								toArray() {
									cursorRead = true;
									index = rows.length;
									return values;
								},
								[Symbol.iterator]() {
									cursorRead = true;
									return values[Symbol.iterator]();
								}
							};
						},
						[Symbol.iterator]() {
							cursorRead = true;
							return rows[Symbol.iterator]();
						}
					};
				}
			},
			transactionSync(callback: () => unknown) {
				return callback();
			}
		} as unknown as DurableObjectStorage;

		const db = drizzle(meterDurableObjectStorage(storage, budget));
		db.insert(items).values({ id: 1, name: 'Alpha' }).run();
		expect(cursorRead).toBe(false);
		expect(budget.balanceCredits()).toBe(CREDIT_CAP);

		await Promise.resolve();
		expect(cursorRead).toBe(false);
		expect(budget.balanceCredits()).toBe(CREDIT_CAP - ROW_WRITE_CREDITS);

		const selected = db.select().from(items).all();
		expect(selected).toEqual([{ id: 1, name: 'Alpha' }]);
		await Promise.resolve();
		expect(budget.balanceCredits()).toBe(CREDIT_CAP - ROW_WRITE_CREDITS - 1);
		expect(budget.isExhausted()).toBe(false);
	});
});

describe('room control policy', () => {
	it('stays suspended after restore and names the socket close reason', () => {
		let now = 1_000;
		const budget = new RoomCreditBudget('room-1', () => now);
		expect(budget.applyPolicy({ action: 'suspend' }).ok).toBe(true);
		const saved = budget.peekDebt();

		const revived = new RoomCreditBudget('room-1', () => now);
		revived.restore(saved, now);
		expect(revived.isSuspended()).toBe(true);
		expect(ROOM_SUSPENDED_REASON).toBe('Room suspended');
	});

	it('clamps a lowered cap, keeps a negative balance, and reset restores the defaults', () => {
		let now = 5_000;
		const budget = new RoomCreditBudget('room-1', () => now);
		budget.restore({ balance: 500, asOf: now, cap: 1_000, refill: 100 }, now);
		expect(budget.applyPolicy({ action: 'budget', cap: 200, refill: 50 }).ok).toBe(true);
		expect(budget.policyState().balance).toBe(200);
		expect(budget.policyState().cap).toBe(200);

		const negative = new RoomCreditBudget('room-1', () => now);
		negative.restore({ balance: -500, asOf: now, cap: 1_000, refill: 100 }, now);
		expect(negative.applyPolicy({ action: 'budget', cap: 100, refill: 10 }).ok).toBe(true);
		expect(negative.balanceCredits()).toBe(-500);

		expect(negative.applyPolicy({ action: 'reset' }).ok).toBe(true);
		expect(negative.policyState()).toMatchObject({ cap: CREDIT_CAP, refill: CREDIT_REFILL, suspended: false });
		expect(budget.applyPolicy({ action: 'budget', cap: 10, refill: 11 }).ok).toBe(false);
		expect(budget.policyState().cap).toBe(200);
	});

	it('refills elapsed time at the rate that was active during that time', () => {
		let now = 0;
		const budget = new RoomCreditBudget('room-1', () => now);
		budget.restore({ balance: 0, asOf: 0, cap: 1_000_000, refill: 50_000 }, 0);
		now = 2 * CREDIT_BUCKET_MS;
		expect(budget.applyPolicy({ action: 'budget', cap: 120, refill: 10 }).ok).toBe(true);
		expect(budget.balanceCredits()).toBe(120);
		expect(budget.policyState().refill).toBe(10);
	});
});
