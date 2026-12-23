import { describe, expect, it, vi } from 'vitest';
import { ActivityWindow, writeActivityPoint, type ActivityPoint } from './activity';
import { CREDIT_CAP, CREDIT_REFILL, RoomCreditBudget, type CreditCharge } from './rate-limit';

function charge(overrides: Partial<CreditCharge> = {}): CreditCharge {
	return {
		credits: 10,
		rowsRead: 1,
		rowsWritten: 0,
		requests: 0,
		websocketMessages: 0,
		balance: 100,
		cap: CREDIT_CAP,
		refill: CREDIT_REFILL,
		exhausted: false,
		...overrides
	};
}

describe('ActivityWindow', () => {
	it('coalesces a 10 second window into one point and starts another after it closes', () => {
		let now = 1_000;
		const points: ActivityPoint[] = [];
		const flushes: Array<() => void> = [];
		const window = new ActivityWindow(
			'abc',
			() => now,
			(point) => points.push(point),
			(_delay, flush) => {
				flushes.push(flush);
			}
		);

		window.noteCharge(charge({ credits: 100, balance: 80, rowsRead: 4, rowsWritten: 1, requests: 1 }));
		window.noteCharge(charge({ credits: 50, balance: 40, rowsRead: 2, rowsWritten: 0, websocketMessages: 1 }));
		expect(points).toHaveLength(0);
		expect(flushes).toHaveLength(1);

		now += 10_000;
		flushes[0]?.();
		expect(points).toEqual([
			{
				kind: 'activity',
				index: 'abc',
				sample: {
					credits: 150,
					rowsRead: 6,
					rowsWritten: 1,
					requests: 1,
					websocketMessages: 1,
					lowBalance: 40,
					lastBalance: 40,
					cap: CREDIT_CAP,
					refill: CREDIT_REFILL,
					refusals: 0,
					crossedEmpty: false
				}
			}
		]);

		window.noteCharge(charge({ credits: 7, balance: 30 }));
		expect(flushes).toHaveLength(2);
		flushes[1]?.();
		expect(points[1]).toMatchObject({ kind: 'activity', sample: { credits: 7, refusals: 0 } });
	});

	it('marks the crossing to empty once and keeps later refusals off the credit total', () => {
		let now = 0;
		const points: ActivityPoint[] = [];
		const flushes: Array<() => void> = [];
		const window = new ActivityWindow(
			'abc',
			() => now,
			(point) => points.push(point),
			(_delay, flush) => {
				flushes.push(flush);
			}
		);
		window.noteCharge(charge({ credits: 5, balance: 0, exhausted: true }));
		window.noteCharge(charge({ credits: 5, balance: -10, exhausted: false }));
		window.noteRefusal({ balance: -10, cap: CREDIT_CAP, refill: CREDIT_REFILL });
		flushes[0]?.();

		expect(points[0]).toMatchObject({
			kind: 'activity',
			sample: { credits: 10, refusals: 1, crossedEmpty: true }
		});

		now += 10_000;
		window.noteRefusal({ balance: -10, cap: CREDIT_CAP, refill: CREDIT_REFILL });
		window.noteRefusal({ balance: -10, cap: CREDIT_CAP, refill: CREDIT_REFILL });
		flushes[1]?.();
		expect(points[1]).toMatchObject({
			kind: 'activity',
			sample: { credits: 0, refusals: 2, crossedEmpty: false }
		});
	});

	it('leaves the balance unchanged when the analytics write throws or the binding is missing', () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const budget = new RoomCreditBudget('room-1', () => 0);
		const spent = budget.chargeRows(1, 0);
		const balance = budget.balanceCredits();
		let flush: (() => void) | undefined;
		const window = new ActivityWindow(
			'abc',
			() => 0,
			() => {
				throw new Error('down');
			},
			(_delay, next) => {
				flush = next;
			}
		);
		window.noteCharge(spent);
		expect(() => flush?.()).not.toThrow();
		expect(budget.balanceCredits()).toBe(balance);
		expect(() => writeActivityPoint(undefined, { kind: 'create', index: 'abc' })).not.toThrow();
		expect(() =>
			writeActivityPoint(
				{
					writeDataPoint() {
						throw new Error('down');
					}
				} as unknown as AnalyticsEngineDataset,
				{ kind: 'create', index: 'abc' }
			)
		).not.toThrow();
		expect(budget.balanceCredits()).toBe(balance);
		error.mockRestore();
	});
});
