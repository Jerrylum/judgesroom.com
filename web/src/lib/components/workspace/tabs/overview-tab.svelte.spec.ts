import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { EssentialData } from '@judgesroom.com/protocol/src/event';
import type { TeamInfoAndData } from '#lib/team.svelte.ts';
import { app, AppUI, subscriptions, tabs } from '#lib/index.svelte.ts';
import { takeEventSettingsPage } from '#lib/event-setup.ts';
import { OverviewTab } from '#lib/tab.svelte.ts';
import OverviewTabView from './OverviewTab.svelte';

const TEAM_1 = '11111111-1111-4111-8111-111111111111';
const TEAM_2 = '22222222-2222-4222-8222-222222222222';
const GROUP_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const GROUP_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function team(id: string, number: string): TeamInfoAndData {
	return {
		id,
		number,
		name: number,
		city: '',
		state: '',
		country: '',
		shortName: number,
		school: '',
		grade: 'High School',
		group: '',
		notebookLink: '',
		hasInnovateAwardSubmissionForm: false,
		notebookDevelopmentStatus: 'undetermined',
		absent: false
	};
}

function room(): EssentialData {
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
		judgeGuideVersion: '2026.12.16',
		notebookRubricScoreStep: 0.5,
		interviewRubricScoreStep: 0.1,
		notebookSubmissionMethod: 'digital',
		teamInfos: [],
		judgeGroups: [
			{ id: GROUP_1, name: 'Group 1', assignedTeams: [TEAM_1] },
			{ id: GROUP_2, name: 'Group 2', assignedTeams: [TEAM_2] }
		],
		awards: [
			{
				name: 'Excellence Award',
				type: 'judged',
				acceptedGrades: ['Middle School', 'High School'],
				winnersCount: 1,
				requireNotebook: true,
				requireTeamInterview: true
			}
		]
	};
}

afterEach(() => {
	vi.restoreAllMocks();
	AppUI.appPhase = 'workspace';
	takeEventSettingsPage();
	for (const key of Object.keys(subscriptions.allSubmissionCaches)) {
		delete subscriptions.allSubmissionCaches[key];
	}
});

describe('Overview preparation checklist', () => {
	it('shows remaining setup and opens the feature for each item', async () => {
		const teams = {
			[TEAM_1]: team(TEAM_1, '100A'),
			[TEAM_2]: team(TEAM_2, '200B')
		};
		const saved = room();
		vi.spyOn(app, 'getCurrentUser').mockReturnValue({ role: 'judge_advisor' } as ReturnType<typeof app.getCurrentUser>);
		vi.spyOn(app, 'getEssentialData').mockReturnValue(saved);
		vi.spyOn(app, 'getAllJudgeGroups').mockReturnValue(saved.judgeGroups);
		vi.spyOn(app, 'getAllTeamInfoAndData').mockReturnValue(teams);
		vi.spyOn(app, 'getExistingJudgesGroupedByGroup').mockReturnValue({});
		vi.spyOn(app, 'getJudgeCount').mockReturnValue(0);
		vi.spyOn(app, 'getCurrentUserJudgeGroup').mockReturnValue(null);
		const openTab = vi.spyOn(tabs, 'addOrReuseTab').mockImplementation(() => {});

		const screen = await render(OverviewTabView, { props: { tab: new OverviewTab(), isActive: true } });

		await expect.element(screen.getByRole('heading', { name: 'Prepare for judging' })).toBeVisible();
		const teamsItem = screen.getByRole('button', { name: 'Teams added — 2 teams' });
		await expect.element(teamsItem).toBeVisible();
		expect((teamsItem.element() as HTMLButtonElement).className).toContain('text-slate-500');
		expect(screen.getByRole('button', { name: 'Awards configured — 1 award' }).elements()).toHaveLength(0);
		await expect.element(screen.getByRole('button', { name: 'All teams are on a judge group' })).toBeVisible();
		await expect
			.element(screen.getByRole('button', { name: '2 judge groups have assigned teams and no judges.' }))
			.toBeVisible();
		await expect
			.element(screen.getByRole('button', { name: 'Import engineering notebook links — 2 teams are missing a link' }))
			.toBeVisible();

		await screen.getByRole('button', { name: '2 judge groups have assigned teams and no judges.' }).click();
		expect(openTab.mock.calls.at(-1)?.[0].type).toBe('judges');

		await screen.getByRole('button', { name: 'Import engineering notebook links — 2 teams are missing a link' }).click();
		expect(openTab.mock.calls.at(-1)?.[0].type).toBe('notebook_sorting');

		await screen.getByRole('button', { name: 'Teams added — 2 teams' }).click();
		expect(AppUI.appPhase).toBe('event_settings');
		expect(takeEventSettingsPage()).toBe('event');
		await expect.element(screen.getByText('Competition Judge Guide: 2026.12.16')).toBeVisible();
	});
});
