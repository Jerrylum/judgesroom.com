import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { tick } from 'svelte';
import type { Award } from '@judgesroom.com/protocol/src/award';
import type { EssentialData } from '@judgesroom.com/protocol/src/event';
import type { TeamInfo } from '@judgesroom.com/protocol/src/team';
import { getOfficialAwardOptionsList } from '#lib/award.svelte.ts';
import { app, dialogs } from '#lib/index.svelte.ts';
import type { TeamInfoAndData } from '#lib/team.svelte.ts';
import EventSettings from './EventSettings.svelte';
import EventSettingsDialogHarness from './EventSettingsDialogHarness.svelte';
import TeamsPanel from './TeamsPanel.svelte';
import EventCodeSetup from './EventCodeSetup.svelte';
import { takeEventSettingsPage } from '#lib/event-setup.ts';

const TEAM_1 = '11111111-1111-4111-8111-111111111111';
const TEAM_2 = '22222222-2222-4222-8222-222222222222';
const TEAM_3 = '33333333-3333-4333-8333-333333333333';
const GROUP_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const GROUP_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function makeTeam(id: string, number: string, name: string, group: string): TeamInfo {
	return {
		id,
		number,
		name,
		city: '',
		state: '',
		country: '',
		shortName: name,
		school: '',
		grade: 'High School',
		group
	};
}

function makeTeamWithData(id: string, number: string, name: string, group: string): TeamInfoAndData {
	return {
		...makeTeam(id, number, name, group),
		notebookLink: '',
		hasInnovateAwardSubmissionForm: false,
		notebookDevelopmentStatus: 'undetermined',
		absent: false
	};
}

/** Matches the award Event Settings restores, so a freshly loaded room is not dirty. */
function officialAward(name: string): Award {
	const match = getOfficialAwardOptionsList('V5RC', ['Middle School', 'High School'], '2026.12.16').find((award) => award.name === name);
	if (!match) throw new Error(`Missing official award ${name}`);
	return match.generateAward();
}

const TM_CSV_HEADER = 'Number,Name,City,State,Country,Short Name,School,Grade';

function tmCsv(rows: string[]): string {
	return [TM_CSV_HEADER, ...rows].join('\n');
}

function makeRoom(overrides: Partial<EssentialData> = {}): EssentialData {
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
		teamInfos: [makeTeam(TEAM_1, '100A', 'Alpha', 'Group 1'), makeTeam(TEAM_2, '200B', 'Beta', 'Group 2')],
		judgeGroups: [
			{ id: GROUP_1, name: 'Group 1', assignedTeams: [TEAM_1] },
			{ id: GROUP_2, name: 'Group 2', assignedTeams: [TEAM_2] }
		],
		awards: [officialAward('Excellence Award')],
		...overrides
	};
}

function createDeferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function setInputValue(input: HTMLInputElement, value: string) {
	const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
	setter?.call(input, value);
	input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function openSettingsPage(screen: Awaited<ReturnType<typeof render>>, name: string, exact = false) {
	const menu = screen.container.querySelector('button[aria-controls="event-settings-nav"]');
	if (menu instanceof HTMLElement && menu.getClientRects().length > 0) {
		await screen.getByRole('button', { name: 'Menu' }).click();
	}
	await (exact ? screen.getByRole('button', { name, exact: true }) : screen.getByRole('button', { name })).click();
}

function uploadCsvFile(container: HTMLElement, fileName: string, contents: string) {
	const input = container.querySelector('input[type="file"]') as HTMLInputElement | null;
	if (!input) throw new Error('File input not found');
	const dt = new DataTransfer();
	dt.items.add(new File([contents], fileName, { type: 'text/csv' }));
	input.files = dt.files;
	input.dispatchEvent(new Event('change', { bubbles: true }));
}

interface PendingRead {
	file: File;
	finish: (text: string) => void;
}

function installManualFileReader() {
	const OriginalFileReader = globalThis.FileReader;
	const pending: PendingRead[] = [];

	class ManualFileReader {
		onload: ((event: ProgressEvent<FileReader>) => void) | null = null;
		onerror: ((event: ProgressEvent<FileReader>) => void) | null = null;

		readAsText(file: File) {
			pending.push({
				file,
				finish: (text: string) => {
					this.onload?.({ target: { result: text } } as unknown as ProgressEvent<FileReader>);
				}
			});
		}
	}

	globalThis.FileReader = ManualFileReader as unknown as typeof FileReader;

	return {
		pending,
		restore: () => {
			globalThis.FileReader = OriginalFileReader;
		}
	};
}

type ApiKeySummary = {
	id: string;
	name: string;
	scopes: string[];
	createdAt: number;
	lastUsedAt: number | null;
};

function setupEventSettingsMocks(options: {
	room?: EssentialData;
	tokenStatusQuery?: () => Promise<{ configured: boolean }>;
	setTokenMutation?: (input: { token: string }) => Promise<void>;
	updateEssentialData?: (data: EssentialData) => Promise<void>;
	updateAllTeamData?: (data: unknown) => Promise<void>;
	updateAllJudges?: (data: unknown) => Promise<void>;
	judges?: { id: string; name: string; groupId: string }[];
	listApiKeys?: () => Promise<ApiKeySummary[]>;
	createApiKey?: (input: { name: string; scopes: string[] }) => Promise<{ token: string }>;
	revokeApiKey?: (input: { id: string }) => Promise<void>;
} = {}) {
	const room = options.room ?? makeRoom();
	app.handleEssentialDataUpdate(room);
	app.handleAllTeamDataUpdate([]);
	app.handleAllJudgesUpdate(options.judges ?? []);

	const updateEssentialData = vi.fn(options.updateEssentialData ?? (async () => {}));
	const updateAllTeamData = vi.fn(options.updateAllTeamData ?? (async () => {}));
	const updateAllJudges = vi.fn(options.updateAllJudges ?? (async () => {}));
	const getTokenStatus = vi.fn(options.tokenStatusQuery ?? (async () => ({ configured: false })));
	const setToken = vi.fn(options.setTokenMutation ?? (async () => {}));
	const listApiKeys = vi.fn(options.listApiKeys ?? (async () => []));
	const createApiKey = vi.fn(options.createApiKey ?? (async () => ({ token: 'jr_test_secret' })));
	const revokeApiKey = vi.fn(options.revokeApiKey ?? (async () => {}));

	const wrpcClient = {
		essential: { updateEssentialData: { mutation: updateEssentialData } },
		team: { updateAllTeamData: { mutation: updateAllTeamData } },
		judge: { updateAllJudges: { mutation: updateAllJudges } },
		robotevents: {
			getRobotEventsApiTokenStatus: { query: getTokenStatus },
			setRobotEventsApiToken: { mutation: setToken }
		},
		apiKeys: {
			listApiKeys: { query: listApiKeys },
			createApiKey: { mutation: createApiKey },
			revokeApiKey: { mutation: revokeApiKey }
		}
	};

	vi.spyOn(app, 'isJudgesRoomJoined').mockReturnValue(true);
	vi.spyOn(app, 'wrpcClient', 'get').mockReturnValue(wrpcClient as unknown as typeof app.wrpcClient);
	const addErrorNotice = vi.spyOn(app, 'addErrorNotice').mockImplementation(() => {});
	const addSuccessNotice = vi.spyOn(app, 'addSuccessNotice').mockImplementation(() => {});

	return {
		updateEssentialData,
		updateAllTeamData,
		updateAllJudges,
		getTokenStatus,
		setToken,
		listApiKeys,
		createApiKey,
		revokeApiKey,
		addErrorNotice,
		addSuccessNotice
	};
}

afterEach(() => {
	vi.restoreAllMocks();
	dialogs.closeAllDialogs();
	takeEventSettingsPage();
});

describe('EventSettings component regressions', () => {
	it('disables Save after two consecutive successful saves', async () => {
		const { updateEssentialData } = setupEventSettingsMocks();
		const screen = await render(EventSettings);

		const nameInput = screen.getByLabelText('Event Name');
		const saveButton = screen.getByRole('button', { name: 'Save' });

		await expect.element(nameInput).toHaveValue('Event A');
		await expect.element(saveButton).toBeDisabled();

		setInputValue(nameInput.element() as HTMLInputElement, 'Event B');
		await expect.element(saveButton).toBeEnabled();
		await saveButton.click();

		await expect.element(saveButton).toBeDisabled();
		expect(updateEssentialData).toHaveBeenCalledTimes(1);
		expect(updateEssentialData.mock.calls[0][0].eventName).toBe('Event B');

		setInputValue(nameInput.element() as HTMLInputElement, 'Event C');
		await expect.element(saveButton).toBeEnabled();
		await saveButton.click();

		await expect.element(saveButton).toBeDisabled();
		expect(updateEssentialData).toHaveBeenCalledTimes(2);
		expect(updateEssentialData.mock.calls[1][0].eventName).toBe('Event C');
	});

	it('preserves concurrent room roster and award updates before the first save', async () => {
		const initialRoom = makeRoom();
		const { updateEssentialData } = setupEventSettingsMocks({ room: initialRoom });
		const screen = await render(EventSettings);

		const nameInput = screen.getByLabelText('Event Name');
		const saveButton = screen.getByRole('button', { name: 'Save' });
		await expect.element(nameInput).toHaveValue('Event A');

		const concurrentTeam = makeTeam(TEAM_3, '300C', 'Gamma', 'Group 1');
		const concurrentRoom: EssentialData = {
			...initialRoom,
			teamInfos: [...initialRoom.teamInfos, concurrentTeam],
			judgeGroups: [
				{ id: GROUP_1, name: 'Group 1', assignedTeams: [TEAM_1, TEAM_3] },
				{ id: GROUP_2, name: 'Group 2', assignedTeams: [TEAM_2] }
			],
			awards: [...initialRoom.awards, officialAward('Think Award')]
		};
		app.handleEssentialDataUpdate(concurrentRoom);
		await tick();

		setInputValue(nameInput.element() as HTMLInputElement, 'Event A Renamed');
		await expect.element(saveButton).toBeEnabled();
		await saveButton.click();
		await expect.element(saveButton).toBeDisabled();

		expect(updateEssentialData).toHaveBeenCalledTimes(1);
		const savedPayload = updateEssentialData.mock.calls[0][0];
		expect(savedPayload.eventName).toBe('Event A Renamed');
		expect(savedPayload.teamInfos.map((team) => team.number)).toEqual(['100A', '200B', '300C']);
		expect(savedPayload.awards.map((award) => award.name)).toEqual(['Excellence Award', 'Think Award']);

		await openSettingsPage(screen, 'Teams');
		await expect.element(screen.getByText('300C')).toBeVisible();
	});

	it('restores saved team groups when discarding an Event import and navigating to Teams', async () => {
		setupEventSettingsMocks();
		vi.spyOn(dialogs, 'showCustom').mockResolvedValue({
			kind: 'full',
			data: {
				robotEventsSku: 'VE-V5-26-99999',
				robotEventsEventId: 99999,
				eventName: 'Imported Event',
				program: 'V5RC',
				eventGradeLevel: 'Blended',
				divisionInfos: [{ id: 1, name: 'Main' }],
				teamInfos: [makeTeamWithData(TEAM_3, '999Z', 'Imported Only', 'Imported Group')],
				awardOptions: []
			},
			divisionId: 1,
			divisionName: 'Main',
			teams: [makeTeamWithData(TEAM_3, '999Z', 'Imported Only', 'Imported Group')]
		});
		const confirmSpy = vi.spyOn(dialogs, 'showConfirmation').mockResolvedValue(true);

		const screen = await render(EventSettings);
		await screen.getByRole('button', { name: 'Connect VEX Events' }).click();
		await expect.element(screen.getByLabelText('Event Name')).toHaveValue('Imported Event');

		await openSettingsPage(screen, 'Teams');
		expect(confirmSpy).toHaveBeenCalledTimes(1);

		await expect.element(screen.getByText('100A')).toBeVisible();
		await expect.element(screen.getByText('200B')).toBeVisible();
		await expect.element(screen.getByText('Group 1')).toBeVisible();
		await expect.element(screen.getByText('Group 2')).toBeVisible();
		expect(screen.container.textContent).not.toContain('999Z');
		expect(screen.container.textContent).not.toContain('Imported Group');
	});

	it('shows an error and Retry when token status fails to load, then loads real status on Retry', async () => {
		let attempts = 0;
		const { getTokenStatus } = setupEventSettingsMocks({
			tokenStatusQuery: async () => {
				attempts += 1;
				if (attempts === 1) throw new Error('network error');
				return { configured: true };
			}
		});

		const screen = await render(EventSettings);
		await openSettingsPage(screen, 'VEX Events connection');

		await expect
			.element(screen.getByText("Could not load this room's VEX Events connection setting. Try again to view or change it."))
			.toBeVisible();
		expect(screen.container.querySelectorAll('input[type="radio"]').length).toBe(0);

		await screen.getByRole('button', { name: 'Retry' }).click();
		expect(getTokenStatus).toHaveBeenCalledTimes(2);

		const ownRadio = screen.getByRole('radio', { name: /Use your own VEX Events API token/i });
		const sharedRadio = screen.getByRole('radio', { name: /Use the shared VEX Events API token pool/i });
		await expect.element(ownRadio).toBeChecked();
		await expect.element(sharedRadio).not.toBeChecked();
		await expect.element(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
	});

	it('locks connection controls while saving a replacement token, then clears the input', async () => {
		const deferred = createDeferred<void>();
		const { setToken } = setupEventSettingsMocks({
			tokenStatusQuery: async () => ({ configured: true }),
			setTokenMutation: () => deferred.promise
		});

		const screen = await render(EventSettings);
		await openSettingsPage(screen, 'VEX Events connection');

		const ownRadio = screen.getByRole('radio', { name: /Use your own VEX Events API token/i });
		const sharedRadio = screen.getByRole('radio', { name: /Use the shared VEX Events API token pool/i });
		const tokenInput = screen.getByLabelText('VEX Events API Token', { exact: true });
		const saveButton = screen.getByRole('button', { name: 'Save' });

		await expect.element(ownRadio).toBeChecked();
		await expect.element(saveButton).toBeDisabled();

		setInputValue(tokenInput.element() as HTMLInputElement, 'replacement-token-123');
		await expect.element(saveButton).toBeEnabled();

		await saveButton.click();
		await expect.element(sharedRadio).toBeDisabled();
		await expect.element(ownRadio).toBeDisabled();
		await expect.element(tokenInput).toBeDisabled();
		await expect.element(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();

		deferred.resolve();
		await expect.element(ownRadio).toBeEnabled();
		await expect.element(ownRadio).toBeChecked();
		await expect.element(tokenInput).toHaveValue('');
		await expect.element(saveButton).toBeDisabled();
		expect(setToken).toHaveBeenCalledWith({ token: 'replacement-token-123' });
	});

	it('removes a configured token when switching to the shared API token pool and saving', async () => {
		const { setToken } = setupEventSettingsMocks({
			tokenStatusQuery: async () => ({ configured: true })
		});

		const screen = await render(EventSettings);
		await openSettingsPage(screen, 'VEX Events connection');

		const sharedRadio = screen.getByRole('radio', { name: /Use the shared VEX Events API token pool/i });
		const saveButton = screen.getByRole('button', { name: 'Save' });

		await sharedRadio.click();
		await expect
			.element(screen.getByText("Saving removes this room's API token. Downloads then use the shared API token pool."))
			.toBeVisible();
		await expect.element(saveButton).toBeEnabled();

		await saveButton.click();
		expect(setToken).toHaveBeenCalledWith({ token: '' });
		await expect.element(sharedRadio).toBeChecked();
		await expect.element(saveButton).toBeDisabled();
		expect(screen.container.textContent).not.toContain("Saving removes this room's API token.");
	});

	it('reports an error and keeps Save enabled when saving a token fails', async () => {
		const { setToken, addErrorNotice } = setupEventSettingsMocks({
			tokenStatusQuery: async () => ({ configured: false }),
			setTokenMutation: async () => {
				throw new Error('save failed');
			}
		});

		const screen = await render(EventSettings);
		await openSettingsPage(screen, 'VEX Events connection');

		const ownRadio = screen.getByRole('radio', { name: /Use your own VEX Events API token/i });
		await ownRadio.click();

		const tokenInput = screen.getByLabelText('VEX Events API Token', { exact: true });
		const saveButton = screen.getByRole('button', { name: 'Save' });
		setInputValue(tokenInput.element() as HTMLInputElement, 'bad-token');
		await saveButton.click();

		expect(setToken).toHaveBeenCalledWith({ token: 'bad-token' });
		expect(addErrorNotice).toHaveBeenCalledWith('The VEX Events API Token could not be saved. Try again.');
		await expect.element(tokenInput).toBeEnabled();
		await expect.element(tokenInput).toHaveValue('bad-token');
		await expect.element(saveButton).toBeEnabled();
	});

	it('lists API keys on the API Keys page without a Save button', async () => {
		const { listApiKeys } = setupEventSettingsMocks({
			listApiKeys: async () => [
				{
					id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
					name: 'Award slides',
					scopes: ['event:read', 'award_winners:read'],
					createdAt: Date.UTC(2026, 0, 2, 3, 4, 5),
					lastUsedAt: null
				}
			]
		});
		const screen = await render(EventSettings);

		await openSettingsPage(screen, 'API Keys');
		await expect.element(screen.getByRole('heading', { name: 'API Keys' })).toBeVisible();
		await expect.element(screen.getByText('Award slides')).toBeVisible();
		expect(screen.container.textContent).not.toContain('Save');
		expect(listApiKeys).toHaveBeenCalledTimes(1);
	});

	it('creates an API key immediately and shows the secret once', async () => {
		let keys: ApiKeySummary[] = [];
		const { createApiKey, listApiKeys } = setupEventSettingsMocks({
			listApiKeys: async () => keys,
			createApiKey: async ({ name, scopes }) => {
				keys = [
					{
						id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
						name,
						scopes,
						createdAt: Date.UTC(2026, 0, 2, 3, 4, 5),
						lastUsedAt: null
					}
				];
				return { token: 'jr_live_secret_once' };
			}
		});
		const screen = await render(EventSettingsDialogHarness);

		await openSettingsPage(screen, 'API Keys');
		await expect.element(screen.getByText('No API keys yet.')).toBeVisible();
		await screen.getByRole('button', { name: 'Create New Key' }).click();

		const nameInput = screen.getByLabelText('Name', { exact: true });
		setInputValue(nameInput.element() as HTMLInputElement, 'Award slides');
		await screen.getByRole('button', { name: 'Create API key' }).click();

		await expect.element(screen.getByText('Your new API key is ready')).toBeVisible();
		await expect.element(screen.getByLabelText('New API key secret')).toHaveValue('jr_live_secret_once');
		expect(createApiKey).toHaveBeenCalledWith({ name: 'Award slides', scopes: ['event:read', 'award_winners:read'] });

		await screen.getByRole('button', { name: 'Dismiss' }).click();
		await expect.element(screen.getByText('Award slides')).toBeVisible();
		expect(screen.container.textContent).not.toContain('jr_live_secret_once');
		expect(listApiKeys.mock.calls.length).toBeGreaterThan(1);
	});

	it('revokes an API key immediately after confirmation', async () => {
		let keys: ApiKeySummary[] = [
			{
				id: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
				name: 'Old slides',
				scopes: ['event:read'],
				createdAt: Date.UTC(2026, 0, 2, 3, 4, 5),
				lastUsedAt: null
			}
		];
		const { revokeApiKey } = setupEventSettingsMocks({
			listApiKeys: async () => keys,
			revokeApiKey: async ({ id }) => {
				keys = keys.filter((key) => key.id !== id);
			}
		});
		const screen = await render(EventSettingsDialogHarness);

		await openSettingsPage(screen, 'API Keys');
		await expect.element(screen.getByText('Old slides')).toBeVisible();
		await screen.getByRole('button', { name: 'Revoke' }).click();
		await expect.element(screen.getByText('Revoke Old slides? Tools using this key will stop working.')).toBeVisible();
		await screen.getByRole('button', { name: 'Revoke' }).click();

		expect(revokeApiKey).toHaveBeenCalledWith({ id: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc' });
		await expect.element(screen.getByText('No API keys yet.')).toBeVisible();
	});

	it('leaves the API Keys page without a discard prompt, and still asks when Event is dirty', async () => {
		setupEventSettingsMocks();
		const confirmSpy = vi.spyOn(dialogs, 'showConfirmation').mockResolvedValue(true);
		const screen = await render(EventSettings);

		await openSettingsPage(screen, 'API Keys');
		await expect.element(screen.getByRole('heading', { name: 'API Keys' })).toBeVisible();
		await openSettingsPage(screen, 'Event', true);
		expect(confirmSpy).not.toHaveBeenCalled();
		await expect.element(screen.getByLabelText('Event Name')).toHaveValue('Event A');

		setInputValue(screen.getByLabelText('Event Name').element() as HTMLInputElement, 'Event B');
		await openSettingsPage(screen, 'API Keys');
		expect(confirmSpy).toHaveBeenCalledTimes(1);
		await expect.element(screen.getByRole('heading', { name: 'API Keys' })).toBeVisible();
	});

	it('saves renamed judge groups and new judges from the Judges page', async () => {
		const judgeId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
		const { updateEssentialData, updateAllJudges } = setupEventSettingsMocks({
			judges: [{ id: judgeId, name: 'Alex', groupId: GROUP_1 }]
		});
		const screen = await render(EventSettings);

		await openSettingsPage(screen, 'Judges', true);
		await expect.element(screen.getByRole('heading', { name: 'Judges', exact: true })).toBeVisible();
		await expect.element(screen.getByText('Alex')).toBeVisible();
		await expect.element(screen.getByText('100A')).toBeVisible();

		const saveButton = screen.getByRole('button', { name: 'Save' });
		await expect.element(saveButton).toBeDisabled();

		await screen.getByTitle('Rename group').nth(0).click();
		const groupNameInput = screen.getByRole('textbox').nth(0);
		setInputValue(groupNameInput.element() as HTMLInputElement, 'Design');
		groupNameInput.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await expect.element(saveButton).toBeEnabled();

		const judgeNameBoxes = screen.getByPlaceholder('Enter judge names (one per line)');
		await judgeNameBoxes.nth(0).fill('Jordan');
		await screen.getByRole('button', { name: 'Add Judges' }).nth(0).click();
		await expect.element(screen.getByText('Jordan')).toBeVisible();

		await saveButton.click();
		await expect.element(saveButton).toBeDisabled();

		expect(updateEssentialData).toHaveBeenCalledTimes(1);
		expect((updateEssentialData.mock.calls[0][0] as EssentialData).judgeGroups[0].name).toBe('Design');
		expect(updateAllJudges).toHaveBeenCalledTimes(1);
		expect((updateAllJudges.mock.calls[0][0] as { name: string }[]).map((judge) => judge.name).sort()).toEqual(['Alex', 'Jordan']);
	});

	it('shows the room judge guide version on the Event page', async () => {
		setupEventSettingsMocks();
		const screen = await render(EventSettings);
		await expect.element(screen.getByText('Competition Judge Guide')).toBeVisible();
		await expect.element(screen.getByText('2026.12.16')).toBeVisible();
	});

	it('keeps Think, Amaze, Build, and Create notebook requirements when saving awards on a 2.0 room', async () => {
		const notebookAwards = ['Think Award', 'Amaze Award', 'Build Award', 'Create Award'].map((name) => {
			const option = getOfficialAwardOptionsList('V5RC', ['Middle School', 'High School'], '2.0').find((award) => award.name === name);
			if (!option) throw new Error(`Missing ${name}`);
			option.isSelected = true;
			return option.generateAward();
		});
		const { updateEssentialData } = setupEventSettingsMocks({
			room: makeRoom({
				judgeGuideVersion: '2.0',
				awards: [officialAward('Excellence Award'), officialAward('Design Award'), ...notebookAwards]
			})
		});
		const screen = await render(EventSettings);
		await openSettingsPage(screen, 'Awards', true);
		const thinkCard = screen.getByRole('heading', { name: 'Think Award' }).element().closest('[role="listitem"]');
		const winners = thinkCard?.querySelector('input[title="Number of winners"]');
		if (!(winners instanceof HTMLInputElement)) throw new Error('Missing Think Award winner count');
		winners.value = '2';
		winners.dispatchEvent(new Event('input', { bubbles: true }));
		await expect.element(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
		await screen.getByRole('button', { name: 'Save' }).click();
		await expect.element(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
		const savedPayload = updateEssentialData.mock.calls[0][0] as EssentialData;
		for (const name of ['Think Award', 'Amaze Award', 'Build Award', 'Create Award']) {
			expect(savedPayload.awards.find((award) => award.name === name)?.requireNotebook).toBe(true);
		}
		expect(savedPayload.judgeGuideVersion).toBe('2.0');
	});

	it('makes award cards draggable on the Awards page without clicking a checkbox first', async () => {
		setupEventSettingsMocks();
		const screen = await render(EventSettings);

		await openSettingsPage(screen, 'Awards', true);
		await expect.element(screen.getByRole('heading', { name: 'Awards', exact: true })).toBeVisible();
		await expect.element(screen.getByRole('heading', { name: 'Think Award' })).toBeVisible();

		const awardCard = screen.getByRole('heading', { name: 'Think Award' }).element().closest('[role="listitem"]');
		expect(awardCard).not.toBeNull();
		expect(awardCard).toHaveAttribute('tabindex', '0');
		expect((awardCard as HTMLElement).style.cursor).toBe('grab');
	});
});

describe('TeamsPanel component regressions', () => {
	let readerHarness: ReturnType<typeof installManualFileReader> | null = null;

	beforeEach(() => {
		readerHarness = null;
	});

	afterEach(() => {
		readerHarness?.restore();
		readerHarness = null;
	});

	it('keeps the current roster and shows an error without a success banner on an empty CSV import', async () => {
		readerHarness = installManualFileReader();
		const screen = await render(TeamsPanel, {
			props: {
				teams: [makeTeamWithData(TEAM_1, '100A', 'Alpha', 'Group 1')],
				notebookSubmissionMethod: 'digital',
				judgeGuideVersion: '2.0',
				robotEventsSku: null,
				robotEventsEventId: null,
				divisionId: null,
				robotEventsApiToken: '',
				onSave: async () => true,
				saveDisabled: true
			}
		});

		uploadCsvFile(screen.container, 'empty.csv', 'Team Number,Team Name\n');
		expect(readerHarness.pending).toHaveLength(1);
		readerHarness.pending[0].finish('Team Number,Team Name\n');
		await tick();

		await expect.element(screen.getByText('That import did not include any teams, so the current team list was kept.')).toBeVisible();
		await expect.element(screen.getByText('100A')).toBeVisible();
		expect(screen.container.textContent).not.toContain('Successfully imported');
	});

	it('keeps the current roster and shows an error banner on an empty VEX Events team import', async () => {
		vi.spyOn(dialogs, 'showCustom').mockResolvedValue({
			kind: 'teams',
			data: {
				robotEventsSku: 'VE-V5-26-11111',
				robotEventsEventId: 11111,
				eventName: 'Connected Event',
				program: 'V5RC',
				eventGradeLevel: 'Blended',
				divisionInfos: [{ id: 1, name: 'Main' }],
				teamInfos: [],
				awardOptions: []
			},
			divisionId: 1,
			divisionName: 'Main',
			teams: []
		});

		const screen = await render(TeamsPanel, {
			props: {
				teams: [makeTeamWithData(TEAM_1, '100A', 'Alpha', 'Group 1')],
				notebookSubmissionMethod: 'digital',
				judgeGuideVersion: '2.0',
				robotEventsSku: 'VE-V5-26-11111',
				robotEventsEventId: 11111,
				divisionId: 1,
				robotEventsApiToken: '',
				onSave: async () => true,
				saveDisabled: true
			}
		});

		await screen.getByRole('button', { name: 'Import Teams' }).click();

		await expect.element(screen.getByText('That import did not include any teams, so the current team list was kept.')).toBeVisible();
		await expect.element(screen.getByText('100A')).toBeVisible();
		expect(screen.container.textContent).not.toContain('Successfully imported');
	});

	it('ignores an older overlapping CSV upload that finishes after a newer one', async () => {
		readerHarness = installManualFileReader();
		const screen = await render(TeamsPanel, {
			props: {
				teams: [makeTeamWithData(TEAM_1, '100A', 'Alpha', 'Group 1')],
				notebookSubmissionMethod: 'digital',
				judgeGuideVersion: '2.0',
				robotEventsSku: null,
				robotEventsEventId: null,
				divisionId: null,
				robotEventsApiToken: '',
				onSave: async () => true,
				saveDisabled: true
			}
		});

		const firstCsv = tmCsv(['111A,Old Team,City,ST,US,Old,School,High School']);
		const secondCsv = tmCsv(['222B,New One,City,ST,US,New1,School,High School', '333C,New Two,City,ST,US,New2,School,High School']);

		uploadCsvFile(screen.container, 'first.csv', firstCsv);
		uploadCsvFile(screen.container, 'second.csv', secondCsv);
		expect(readerHarness.pending).toHaveLength(2);

		// Finish the newer upload first, then let the older upload resolve last.
		readerHarness.pending[1].finish(secondCsv);
		await tick();
		await expect.element(screen.getByText('222B')).toBeVisible();
		await expect.element(screen.getByText('333C')).toBeVisible();

		readerHarness.pending[0].finish(firstCsv);
		await tick();
		await expect.element(screen.getByText('222B')).toBeVisible();
		await expect.element(screen.getByText('333C')).toBeVisible();
		expect(screen.container.textContent).not.toContain('111A');
	});
});

describe('EventCodeSetup component regressions', () => {
	let readerHarness: ReturnType<typeof installManualFileReader> | null = null;

	afterEach(() => {
		readerHarness?.restore();
		readerHarness = null;
	});

	it('ignores an older overlapping CSV upload in the creation wizard', async () => {
		readerHarness = installManualFileReader();
		const screen = await render(EventCodeSetup, {
			props: {
				isEditingEventSetup: false,
				robotEventsSku: null,
				robotEventsEventId: null,
				divisionId: null,
				eventName: 'New Event',
				selectedProgram: 'V5RC',
				selectedEventGradeLevel: 'Blended',
				teams: [],
				awardOptions: [],
				notebookSubmissionMethod: 'digital',
				judgeGuideVersion: '2026.12.16',
				robotEventsApiToken: '',
				removeRobotEventsApiToken: false,
				robotEventsApiTokenConfigured: false,
				importMethod: 'manual',
				rosterStatus: 'idle',
				divisionLabel: null,
				onNext: () => {}
			}
		});

		const firstCsv = tmCsv(['111A,Old Team,City,ST,US,Old,School,High School']);
		const secondCsv = tmCsv(['222B,New One,City,ST,US,New1,School,High School', '333C,New Two,City,ST,US,New2,School,High School']);

		uploadCsvFile(screen.container, 'first.csv', firstCsv);
		uploadCsvFile(screen.container, 'second.csv', secondCsv);
		expect(readerHarness.pending).toHaveLength(2);

		readerHarness.pending[1].finish(secondCsv);
		await tick();
		await expect.element(screen.getByText('Total Teams: 2')).toBeVisible();

		readerHarness.pending[0].finish(firstCsv);
		await tick();
		await expect.element(screen.getByText('Total Teams: 2')).toBeVisible();
	});
});
