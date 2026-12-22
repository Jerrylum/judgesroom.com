import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { tick } from 'svelte';
import type { EssentialData } from '@judgesroom.com/protocol/src/event';
import { app, dialogs } from '#lib/index.svelte.ts';
import { forgetJudgeGuideNoticeDismissals, wasJudgeGuideNoticeDismissed } from '#lib/judge-guide-notice.ts';
import Workspace from './Workspace.svelte';

const GROUP_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function room(judgeGuideVersion: EssentialData['judgeGuideVersion']): EssentialData {
	return {
		robotEventsSku: null,
		robotEventsEventId: null,
		divisionId: null,
		eventName: 'Event A',
		program: 'V5RC',
		eventGradeLevel: 'Blended',
		judgingMethod: 'assigned',
		judgingStep: 'beginning',
		accessControlEnabled: false,
		judgeGuideVersion,
		notebookRubricScoreStep: 0.5,
		interviewRubricScoreStep: 0.1,
		notebookSubmissionMethod: 'digital',
		teamInfos: [],
		judgeGroups: [{ id: GROUP_1, name: 'Group 1', assignedTeams: [] }],
		awards: []
	};
}

function createDeferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}

function setupWorkspaceMocks(judgeGuideVersion: EssentialData['judgeGuideVersion']) {
	const saved = room(judgeGuideVersion);
	vi.spyOn(app, 'isJudgingReady').mockReturnValue(true);
	vi.spyOn(app, 'isJudgesRoomJoined').mockReturnValue(true);
	vi.spyOn(app, 'hasEssentialData').mockReturnValue(true);
	vi.spyOn(app, 'getPermit').mockReturnValue({} as ReturnType<typeof app.getPermit>);
	vi.spyOn(app, 'getEssentialData').mockReturnValue(saved);
	vi.spyOn(app, 'getEventName').mockReturnValue(saved.eventName);
	vi.spyOn(app, 'getCurrentUser').mockReturnValue({ role: 'judge_advisor' } as ReturnType<typeof app.getCurrentUser>);
	vi.spyOn(app, 'getCurrentUserJudgeGroup').mockReturnValue(null);
	vi.spyOn(app, 'getAllJudgeGroups').mockReturnValue(saved.judgeGroups);
	vi.spyOn(app, 'getAllTeamInfoAndData').mockReturnValue({});
	vi.spyOn(app, 'getExistingJudgesGroupedByGroup').mockReturnValue({});
	vi.spyOn(app, 'getJudgeCount').mockReturnValue(0);
	vi.spyOn(app, 'getAllJudges').mockReturnValue([]);
	vi.spyOn(app, 'getSessionEpoch').mockReturnValue(0);
	vi.spyOn(app, 'isAccessControlEnabled').mockReturnValue(false);
	vi.spyOn(app, 'getConnectionState').mockReturnValue('connected');
	vi.spyOn(app, 'getJudgesRoomUrl').mockReturnValue('https://example.test/room');
	vi.spyOn(app, 'addErrorNotice').mockImplementation(() => {});

	const wrpcClient = {
		judging: {
			subscribeAwardRankings: { mutation: vi.fn(async () => []) },
			unsubscribeAwardRankings: { notify: vi.fn() },
			subscribeReviewedTeams: { mutation: vi.fn(async () => []) },
			unsubscribeReviewedTeams: { notify: vi.fn() },
			subscribeSubmissionCaches: { mutation: vi.fn(async () => []) },
			unsubscribeSubmissionCaches: { notify: vi.fn() }
		},
		media: {
			listAllTeamPhotos: { query: vi.fn(async () => []) }
		}
	};
	vi.spyOn(app, 'wrpcClient', 'get').mockReturnValue(wrpcClient as unknown as typeof app.wrpcClient);
}

beforeEach(() => {
	vi.restoreAllMocks();
	forgetJudgeGuideNoticeDismissals();
});

afterEach(() => {
	dialogs.closeAllDialogs();
	forgetJudgeGuideNoticeDismissals();
});

describe('Workspace judge guide reminder', () => {
	it('shows the older-guide notice once and dismisses only after close', async () => {
		setupWorkspaceMocks('2.0');
		const pending = createDeferred<void>();
		const alert = vi.spyOn(dialogs, 'showAlert').mockReturnValue(pending.promise);
		await render(Workspace);

		await expect.poll(() => alert.mock.calls.length).toBe(1);
		expect(alert.mock.calls[0][0].title).toBe('Older Competition Judge Guide');
		expect(alert.mock.calls[0][0].message).toContain('2026.12.16');
		expect(wasJudgeGuideNoticeDismissed('older')).toBe(false);
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(false);

		pending.resolve();
		await expect.poll(() => wasJudgeGuideNoticeDismissed('older')).toBe(true);
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(false);
	});

	it('shows the new notebook-rule notice on a 2026.12.16 room unless setup already dismissed it', async () => {
		setupWorkspaceMocks('2026.12.16');
		const alert = vi.spyOn(dialogs, 'showAlert').mockResolvedValue(undefined);
		await render(Workspace);
		await expect.poll(() => alert.mock.calls.length).toBe(1);
		expect(alert.mock.calls[0][0].title).toBe('Competition Judge Guide 2026.12.16');
		await expect.poll(() => wasJudgeGuideNoticeDismissed('new')).toBe(true);
		expect(wasJudgeGuideNoticeDismissed('older')).toBe(false);

		alert.mockClear();
		await render(Workspace);
		await tick();
		expect(alert).not.toHaveBeenCalled();
	});

	it('does not show the new-rule notice on a 2.0 room', async () => {
		setupWorkspaceMocks('2.0');
		const alert = vi.spyOn(dialogs, 'showAlert').mockResolvedValue(undefined);
		await render(Workspace);
		await expect.poll(() => alert.mock.calls.length).toBe(1);
		expect(alert.mock.calls[0][0].title).toBe('Older Competition Judge Guide');
		expect(alert.mock.calls[0][0].message).not.toContain('Fully Developed Engineering Notebook');
	});

	it('still shows the new-rule notice after the older-guide notice was dismissed', async () => {
		setupWorkspaceMocks('2.0');
		const olderAlert = vi.spyOn(dialogs, 'showAlert').mockResolvedValue(undefined);
		await render(Workspace);
		await expect.poll(() => wasJudgeGuideNoticeDismissed('older')).toBe(true);
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(false);

		olderAlert.mockClear();
		setupWorkspaceMocks('2026.12.16');
		await render(Workspace);
		await expect.poll(() => olderAlert.mock.calls.length).toBe(1);
		expect(olderAlert.mock.calls[0][0].title).toBe('Competition Judge Guide 2026.12.16');
	});

	it('does not rewrite the dismissal flag if leave clears it while the notice is still open', async () => {
		setupWorkspaceMocks('2026.12.16');
		const pending = createDeferred<void>();
		const alert = vi.spyOn(dialogs, 'showAlert').mockReturnValue(pending.promise);
		await render(Workspace);
		await expect.poll(() => alert.mock.calls.length).toBe(1);

		forgetJudgeGuideNoticeDismissals();
		pending.resolve();
		await tick();
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(false);
		expect(wasJudgeGuideNoticeDismissed('older')).toBe(false);
	});
});
