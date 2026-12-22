import { LATEST_JUDGE_GUIDE_VERSION } from '@judgesroom.com/protocol/src/judge-guide';

export type JudgeGuideNoticeKind = 'older' | 'new';

const NEW_STORAGE_KEY = `judgeGuideNoticeDismissed:${LATEST_JUDGE_GUIDE_VERSION}`;
const OLDER_STORAGE_KEY = `judgeGuideNoticeDismissed:${LATEST_JUDGE_GUIDE_VERSION}:older`;

let dismissalEpoch = 0;

function storageKey(kind: JudgeGuideNoticeKind): string {
	return kind === 'older' ? OLDER_STORAGE_KEY : NEW_STORAGE_KEY;
}

export function judgeGuideNoticeEpoch(): number {
	return dismissalEpoch;
}

export function wasJudgeGuideNoticeDismissed(kind: JudgeGuideNoticeKind): boolean {
	if (typeof localStorage === 'undefined') return false;
	try {
		return localStorage.getItem(storageKey(kind)) === '1';
	} catch {
		return false;
	}
}

export function dismissJudgeGuideNotice(kind: JudgeGuideNoticeKind, epoch: number): void {
	if (epoch !== dismissalEpoch) return;
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(storageKey(kind), '1');
	} catch {
		// private mode / quota
	}
}

export function forgetJudgeGuideNoticeDismissals(): void {
	dismissalEpoch += 1;
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.removeItem(NEW_STORAGE_KEY);
		localStorage.removeItem(OLDER_STORAGE_KEY);
	} catch {
		// private mode / quota
	}
}
