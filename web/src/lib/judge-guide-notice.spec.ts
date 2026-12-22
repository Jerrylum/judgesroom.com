import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	dismissJudgeGuideNotice,
	forgetJudgeGuideNoticeDismissals,
	judgeGuideNoticeEpoch,
	wasJudgeGuideNoticeDismissed
} from './judge-guide-notice';

const NEW_STORAGE_KEY = 'judgeGuideNoticeDismissed:2026.12.16';
const OLDER_STORAGE_KEY = 'judgeGuideNoticeDismissed:2026.12.16:older';

const memoryStorage = new Map<string, string>();

const localStorageStub = {
	getItem(key: string) {
		return memoryStorage.get(key) ?? null;
	},
	setItem(key: string, value: string) {
		memoryStorage.set(key, value);
	},
	removeItem(key: string) {
		memoryStorage.delete(key);
	}
};

beforeEach(() => {
	Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorageStub });
	forgetJudgeGuideNoticeDismissals();
	memoryStorage.clear();
});

afterEach(() => {
	memoryStorage.clear();
});

describe('judge guide notice dismissal', () => {
	it('stores a release-scoped flag only after dismiss is called', () => {
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(false);
		dismissJudgeGuideNotice('new', judgeGuideNoticeEpoch());
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(true);
		expect(memoryStorage.get(NEW_STORAGE_KEY)).toBe('1');
		expect(memoryStorage.has('judgeGuideNoticeDismissed')).toBe(false);
	});

	it('reads the flag from localStorage after a refresh', () => {
		memoryStorage.set(NEW_STORAGE_KEY, '1');
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(true);
	});

	it('does not treat an older global flag as dismissed', () => {
		memoryStorage.set('judgeGuideNoticeDismissed', '1');
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(false);
		expect(wasJudgeGuideNoticeDismissed('older')).toBe(false);
	});

	it('keeps older-guide and new-rule dismissals on separate keys', () => {
		dismissJudgeGuideNotice('older', judgeGuideNoticeEpoch());
		expect(wasJudgeGuideNoticeDismissed('older')).toBe(true);
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(false);
		expect(memoryStorage.get(OLDER_STORAGE_KEY)).toBe('1');
		expect(memoryStorage.has(NEW_STORAGE_KEY)).toBe(false);

		dismissJudgeGuideNotice('new', judgeGuideNoticeEpoch());
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(true);
		expect(wasJudgeGuideNoticeDismissed('older')).toBe(true);
	});

	it('clears both flags when leaving the room', () => {
		dismissJudgeGuideNotice('older', judgeGuideNoticeEpoch());
		dismissJudgeGuideNotice('new', judgeGuideNoticeEpoch());
		forgetJudgeGuideNoticeDismissals();
		expect(wasJudgeGuideNoticeDismissed('older')).toBe(false);
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(false);
		expect(memoryStorage.has(NEW_STORAGE_KEY)).toBe(false);
		expect(memoryStorage.has(OLDER_STORAGE_KEY)).toBe(false);
	});

	it('ignores a dismiss that lands after leave cleared the flags', () => {
		const epoch = judgeGuideNoticeEpoch();
		forgetJudgeGuideNoticeDismissals();
		dismissJudgeGuideNotice('new', epoch);
		dismissJudgeGuideNotice('older', epoch);
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(false);
		expect(wasJudgeGuideNoticeDismissed('older')).toBe(false);
	});
});
