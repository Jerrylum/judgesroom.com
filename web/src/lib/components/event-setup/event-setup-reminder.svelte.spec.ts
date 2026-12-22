import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { tick } from 'svelte';
import { app, dialogs } from '#lib/index.svelte.ts';
import {
	dismissJudgeGuideNotice,
	forgetJudgeGuideNoticeDismissals,
	judgeGuideNoticeEpoch,
	wasJudgeGuideNoticeDismissed
} from '#lib/judge-guide-notice.ts';
import EventSetup from './EventSetup.svelte';

vi.mock('$app/env/public', () => ({
	PUBLIC_TURNSTILE_SITE_KEY: 'test-site-key'
}));

const TM_CSV_HEADER = 'Number,Name,City,State,Country,Short Name,School,Grade';

function tmCsv(rows: string[]): string {
	return [TM_CSV_HEADER, ...rows].join('\n');
}

function createDeferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}

function uploadCsvFile(container: HTMLElement, fileName: string, contents: string) {
	const input = container.querySelector('input[type="file"]') as HTMLInputElement | null;
	if (!input) throw new Error('File input not found');
	const dt = new DataTransfer();
	dt.items.add(new File([contents], fileName, { type: 'text/csv' }));
	input.files = dt.files;
	input.dispatchEvent(new Event('change', { bubbles: true }));
}

beforeEach(() => {
	forgetJudgeGuideNoticeDismissals();
	vi.spyOn(app, 'isJudgesRoomJoined').mockReturnValue(false);
	vi.spyOn(app, 'getEssentialData').mockReturnValue(null);
	vi.spyOn(app, 'getAllTeamData').mockReturnValue({});
});

afterEach(() => {
	vi.restoreAllMocks();
	dialogs.closeAllDialogs();
	forgetJudgeGuideNoticeDismissals();
});

async function openNewRoomAwardStep(screen: Awaited<ReturnType<typeof render>>) {
	await screen.getByText('Set up manually').click();
	uploadCsvFile(screen.container, 'teams.csv', tmCsv(['111A,Alpha,City,ST,US,Alpha,School,High School']));
	await expect.element(screen.getByText('Total Teams: 1')).toBeVisible();
	await screen.getByRole('button', { name: 'Next: Judging' }).click();
	await screen.getByRole('button', { name: 'Next: Awards' }).click();
}

describe('EventSetup judge guide reminder', () => {
	it('shows the 2026.12.16 notice on the first award step and dismisses only after close', async () => {
		const pending = createDeferred<void>();
		const alert = vi.spyOn(dialogs, 'showAlert').mockReturnValue(pending.promise);
		const screen = await render(EventSetup);
		await openNewRoomAwardStep(screen);

		await expect.poll(() => alert.mock.calls.length).toBe(1);
		expect(alert.mock.calls[0][0].title).toBe('Competition Judge Guide 2026.12.16');
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(false);

		pending.resolve();
		await expect.poll(() => wasJudgeGuideNoticeDismissed('new')).toBe(true);
	});

	it('does not show the award-step notice again after this release was dismissed', async () => {
		const alert = vi.spyOn(dialogs, 'showAlert').mockResolvedValue(undefined);
		const first = await render(EventSetup);
		await openNewRoomAwardStep(first);
		await expect.poll(() => alert.mock.calls.length).toBe(1);
		await expect.poll(() => wasJudgeGuideNoticeDismissed('new')).toBe(true);

		alert.mockClear();
		const second = await render(EventSetup);
		await openNewRoomAwardStep(second);
		await tick();
		expect(alert).not.toHaveBeenCalled();
	});

	it('still shows the award-step notice after only the older-guide notice was dismissed', async () => {
		dismissJudgeGuideNotice('older', judgeGuideNoticeEpoch());
		const alert = vi.spyOn(dialogs, 'showAlert').mockResolvedValue(undefined);
		const screen = await render(EventSetup);
		await openNewRoomAwardStep(screen);
		await expect.poll(() => alert.mock.calls.length).toBe(1);
		expect(alert.mock.calls[0][0].title).toBe('Competition Judge Guide 2026.12.16');
	});

	it('does not rewrite the dismissal flag if leave clears it while the award-step notice is still open', async () => {
		const pending = createDeferred<void>();
		const alert = vi.spyOn(dialogs, 'showAlert').mockReturnValue(pending.promise);
		const screen = await render(EventSetup);
		await openNewRoomAwardStep(screen);
		await expect.poll(() => alert.mock.calls.length).toBe(1);

		forgetJudgeGuideNoticeDismissals();
		pending.resolve();
		await tick();
		expect(wasJudgeGuideNoticeDismissed('new')).toBe(false);
	});
});
