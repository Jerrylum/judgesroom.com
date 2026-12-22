<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import AwardsPanel from './AwardsPanel.svelte';
	import EventPanel from './EventPanel.svelte';
	import JudgingPanel from './JudgingPanel.svelte';
	import MiscellaneousPanel from './MiscellaneousPanel.svelte';
	import TeamsPanel from './TeamsPanel.svelte';
	import JudgesPanel from './JudgesPanel.svelte';
	import VexEventsConnectionPanel from './VexEventsConnectionPanel.svelte';
	import ApiKeysPanel from './ApiKeysPanel.svelte';
	import RemoveAwardsDialog from './RemoveAwardsDialog.svelte';
	import AccessLinkVerifyDialog from '#lib/components/access/AccessLinkVerifyDialog.svelte';
	import { onMount } from 'svelte';
	import { app, AppUI, dialogs } from '#lib/index.svelte.ts';
	import { AwardOptions, getOfficialAwardOptionsList, restoreAwardOptions } from '#lib/award.svelte.ts';
	import { type TeamInfoAndData } from '#lib/team.svelte.ts';
	import type { Program } from '@judgesroom.com/protocol/src/award';
	import { initialNotebookDevelopmentStatus, type NotebookSubmissionMethod } from '@judgesroom.com/protocol/src/team';
	import { type JudgingMethod } from '@judgesroom.com/protocol/src/judging';
	import { getEventGradeLevelOptions } from '#lib/event.svelte.ts';
	import {
		changeSettingsPage,
		eventSaveSelection,
		isEventStepReady,
		isVexEventsConnectionDirty,
		removedTeams,
		showVexEventsConnectionForm,
		resolveEventSettingsBaseline,
		takeEventSettingsPage,
		sectionEssentialData,
		sectionIsDirty,
		teamDataForEventSave,
		judgesSectionIsDirty,
		type RosterStatus,
		type SetupSection,
		type VexEventsTokenStatus
	} from '#lib/event-setup.ts';
	import { EditingJudgeGroup } from '#lib/judging.svelte.ts';
	import type { Judge } from '@judgesroom.com/protocol/src/judging';
	import { DEFAULT_RUBRIC_SCORE_STEP, type EssentialData, type EventGradeLevel } from '@judgesroom.com/protocol/src/event';
	import { LATEST_JUDGE_GUIDE_VERSION, type JudgeGuideVersion } from '@judgesroom.com/protocol/src/judge-guide';
	import { translateConnectionCloseReason } from '#lib/app.svelte.ts';
	import { errorToString } from '#lib/utils.svelte.ts';

	type SettingsPage = 'event' | 'judging' | 'teams' | 'judges' | 'awards' | 'miscellaneous' | 'connection' | 'apiKeys';

	const pages: { id: SettingsPage; label: () => string }[] = [
		{ id: 'event', label: () => m.event_and_teams() },
		{ id: 'judging', label: () => m.judging_settings() },
		{ id: 'teams', label: () => m.settings_teams() },
		{ id: 'judges', label: () => m.settings_judges() },
		{ id: 'awards', label: () => m.awards_setup() },
		{ id: 'miscellaneous', label: () => m.settings_room_access() },
		{ id: 'connection', label: () => m.vex_events_connection() },
		{ id: 'apiKeys', label: () => m.api_keys() }
	];

	let currentPage = $state<SettingsPage>(takeEventSettingsPage());
	let navOpen = $state(false);
	let headerHeight = $state(0);
	let loaded = $state(false);
	let accessControlEnabled = $state(false);
	let wasAccessControlEnabled = $state(false);
	let notebookRubricScoreStep = $state(DEFAULT_RUBRIC_SCORE_STEP);
	let interviewRubricScoreStep = $state(DEFAULT_RUBRIC_SCORE_STEP);
	let notebookSubmissionMethod: NotebookSubmissionMethod = $state('digital');
	let robotEventsApiToken = $state('');
	let removeRobotEventsApiToken = $state(false);
	let robotEventsApiTokenConfigured = $state(false);
	let tokenStatus = $state<VexEventsTokenStatus>('failed');
	let tokenStatusLoading = $state(false);
	let importMethod = $state<'robotevents' | 'manual'>('manual');
	let rosterStatus = $state<RosterStatus>('idle');
	let divisionLabel = $state<string | null>(null);
	let robotEventsSku: string | null = $state(null);
	let robotEventsEventId: number | null = $state(null);
	let divisionId: number | null = $state(null);
	let eventName: string = $state('My Event');
	let selectedProgram: Program = $state('V5RC');
	let selectedEventGradeLevel: EventGradeLevel = $state('Blended');
	let teams: TeamInfoAndData[] = $state([]);
	let judgingMethod: JudgingMethod = $state('assigned');
	let judgeGroups: EditingJudgeGroup[] = $state([]);
	let judges: Judge[] = $state([]);
	let savedJudges: Judge[] = $state([]);
	let savingSection = false;
	// The baseline has to stay reactive. A plain value leaves Save enabled after the second successful save.
	let savedSetup = $state<EssentialData | null>(null);
	let settingsRosterRevision = $state(0);
	let awardOptions: AwardOptions[] = $state([]);
	let judgeGuideVersion: JudgeGuideVersion = $state(LATEST_JUDGE_GUIDE_VERSION);

	const eventStepReady = $derived(isEventStepReady({ importMethod, eventName, rosterStatus, teamCount: teams.length }));
	const selectedAwards = $derived(awardOptions.filter((award) => award.isSelected).map((award) => award.generateAward()));
	const tokenPending = $derived(isVexEventsConnectionDirty(removeRobotEventsApiToken, robotEventsApiToken));

	function savedRoom(): EssentialData | null {
		return resolveEventSettingsBaseline(savedSetup);
	}

	function pageSection(page: SettingsPage): SetupSection | null {
		if (page === 'event') return 'event';
		if (page === 'judging') return 'judging';
		if (page === 'teams') return 'teams';
		if (page === 'judges') return 'judges';
		if (page === 'awards') return 'awards';
		if (page === 'miscellaneous') return 'review';
		return null;
	}

	function serializeJudgeGroups(groups: EditingJudgeGroup[], teamIds?: Set<string>) {
		return groups.map((group) => ({
			id: group.id,
			name: group.name,
			assignedTeams: group.assignedTeams.map((team) => team.id).filter((teamId) => !teamIds || teamIds.has(teamId))
		}));
	}

	function copyJudges(source: readonly Judge[]): Judge[] {
		return source.map((judge) => ({ ...judge }));
	}

	function editingJudgeGroupsFrom(groups: EssentialData['judgeGroups'], teamList: TeamInfoAndData[]): EditingJudgeGroup[] {
		return groups.map((group) => {
			const judgeGroup = new EditingJudgeGroup(group.name);
			Object.assign(judgeGroup, { id: group.id });
			judgeGroup.assignedTeams = group.assignedTeams
				.map((id) => teamList.find((team) => team.id === id) ?? null)
				.filter((team): team is TeamInfoAndData => team !== null);
			return judgeGroup;
		});
	}

	function loadJudgeRoster(eventSetup: EssentialData, teamList: TeamInfoAndData[]) {
		judgeGroups = editingJudgeGroupsFrom(eventSetup.judgeGroups, teamList);
		judges = copyJudges(app.getAllJudges());
	}

	const pageDirty = $derived.by(() => {
		const saved = savedRoom();
		if (currentPage === 'judges') {
			if (!saved) return false;
			return judgesSectionIsDirty({
				savedGroups: saved.judgeGroups,
				savedJudges,
				groups: serializeJudgeGroups(judgeGroups),
				judges
			});
		}
		const section = pageSection(currentPage);
		if (!section || !saved) return false;
		return sectionIsDirty({
			section,
			saved,
			event: {
				robotEventsSku,
				robotEventsEventId,
				divisionId,
				eventName,
				program: selectedProgram,
				eventGradeLevel: selectedEventGradeLevel
			},
			judging: {
				judgingMethod,
				notebookSubmissionMethod,
				notebookRubricScoreStep,
				interviewRubricScoreStep
			},
			accessControlEnabled,
			teams,
			awards: selectedAwards
		});
	});
	const sectionDirty = $derived(currentPage === 'connection' ? tokenPending : pageDirty || tokenPending);

	function loadCurrentData() {
		const eventSetup = app.getEssentialData();
		if (!eventSetup) return;
		savedSetup = eventSetup;
		applyEssentialData(eventSetup);
	}

	function applyEssentialData(eventSetup: EssentialData) {
		const allTeamData = app.getAllTeamData();
		robotEventsSku = eventSetup.robotEventsSku;
		robotEventsEventId = eventSetup.robotEventsEventId;
		divisionId = eventSetup.divisionId;
		eventName = eventSetup.eventName;
		selectedProgram = eventSetup.program;
		selectedEventGradeLevel = eventSetup.eventGradeLevel;
		const gradeOptions = getEventGradeLevelOptions(selectedProgram);
		const possibleGrades = gradeOptions.find((grade) => grade.value === selectedEventGradeLevel)?.grades ?? [];
		judgeGuideVersion = eventSetup.judgeGuideVersion;
		awardOptions = restoreAwardOptions(
			eventSetup.awards,
			getOfficialAwardOptionsList(selectedProgram, possibleGrades, eventSetup.judgeGuideVersion),
			selectedProgram
		);
		teams = eventSetup.teamInfos.map((teamInfo) => {
			const teamData = allTeamData[teamInfo.id] || {
				id: teamInfo.id,
				notebookLink: '',
				hasInnovateAwardSubmissionForm: false,
				notebookDevelopmentStatus: initialNotebookDevelopmentStatus(eventSetup.notebookSubmissionMethod, ''),
				absent: false
			};
			return { ...teamInfo, ...teamData } satisfies TeamInfoAndData;
		});
		judgingMethod = eventSetup.judgingMethod;
		loadJudgeRoster(eventSetup, teams);
		savedJudges = copyJudges(judges);
		accessControlEnabled = eventSetup.accessControlEnabled;
		wasAccessControlEnabled = eventSetup.accessControlEnabled;
		notebookRubricScoreStep = eventSetup.notebookRubricScoreStep;
		interviewRubricScoreStep = eventSetup.interviewRubricScoreStep;
		notebookSubmissionMethod = eventSetup.notebookSubmissionMethod;
		importMethod = eventSetup.robotEventsSku && eventSetup.robotEventsEventId && eventSetup.divisionId ? 'robotevents' : 'manual';
		if (teams.length > 0) rosterStatus = 'ready';
		settingsRosterRevision += 1;
	}

	function teamInfoOf(team: TeamInfoAndData, group: string) {
		return {
			id: team.id,
			number: team.number,
			name: team.name,
			city: team.city,
			state: team.state,
			country: team.country,
			shortName: team.shortName,
			school: team.school,
			grade: team.grade,
			group
		};
	}

	function teamsFromEssential(saved: EssentialData): TeamInfoAndData[] {
		const allTeamData = app.getAllTeamData();
		return saved.teamInfos.map((teamInfo) => {
			const teamData = allTeamData[teamInfo.id] || {
				id: teamInfo.id,
				notebookLink: '',
				hasInnovateAwardSubmissionForm: false,
				notebookDevelopmentStatus: initialNotebookDevelopmentStatus(saved.notebookSubmissionMethod, ''),
				absent: false
			};
			return { ...teamInfo, ...teamData } satisfies TeamInfoAndData;
		});
	}

	function restoreAwards(saved: EssentialData) {
		const gradeOptions = getEventGradeLevelOptions(saved.program);
		const possibleGrades = gradeOptions.find((grade) => grade.value === saved.eventGradeLevel)?.grades ?? [];
		awardOptions = restoreAwardOptions(
			saved.awards,
			getOfficialAwardOptionsList(saved.program, possibleGrades, saved.judgeGuideVersion),
			saved.program
		);
	}

	function restorePage(page: SettingsPage) {
		const saved = savedRoom();
		if (!saved) return;
		if (page === 'event') {
			robotEventsSku = saved.robotEventsSku;
			robotEventsEventId = saved.robotEventsEventId;
			divisionId = saved.divisionId;
			eventName = saved.eventName;
			selectedProgram = saved.program;
			selectedEventGradeLevel = saved.eventGradeLevel;
			judgeGuideVersion = saved.judgeGuideVersion;
			teams = teamsFromEssential(saved);
			importMethod = saved.robotEventsSku && saved.robotEventsEventId && saved.divisionId ? 'robotevents' : 'manual';
			rosterStatus = saved.teamInfos.length > 0 ? 'ready' : 'idle';
			restoreAwards(saved);
			settingsRosterRevision += 1;
			return;
		}
		if (page === 'judging') {
			judgingMethod = saved.judgingMethod;
			notebookSubmissionMethod = saved.notebookSubmissionMethod;
			notebookRubricScoreStep = saved.notebookRubricScoreStep;
			interviewRubricScoreStep = saved.interviewRubricScoreStep;
			return;
		}
		if (page === 'teams') {
			teams = teamsFromEssential(saved);
			settingsRosterRevision += 1;
			return;
		}
		if (page === 'judges') {
			judgeGroups = editingJudgeGroupsFrom(saved.judgeGroups, teams);
			judges = copyJudges(savedJudges);
			settingsRosterRevision += 1;
			return;
		}
		if (page === 'awards') {
			restoreAwards(saved);
			return;
		}
		if (page === 'miscellaneous') {
			accessControlEnabled = saved.accessControlEnabled;
			return;
		}
		robotEventsApiToken = '';
		removeRobotEventsApiToken = false;
	}

	function judgeGroupsForSave(teamIds: Set<string>, saved: EssentialData) {
		const live = app.getAllJudgeGroups();
		const source = live.length > 0 ? live : saved.judgeGroups;
		return source.map((group) => ({
			id: group.id,
			name: group.name,
			assignedTeams: group.assignedTeams.filter((teamId) => teamIds.has(teamId))
		}));
	}

	async function confirmRemovedAwards(nextAwards: { name: string }[], saved: EssentialData): Promise<boolean> {
		const kept = new Set(nextAwards.map((award) => award.name));
		const removed = saved.awards.map((award) => award.name).filter((name) => !kept.has(name));
		if (removed.length === 0) return true;
		const confirmed = await dialogs.showCustom(RemoveAwardsDialog, {
			props: {
				title: m.remove_saved_awards_title(),
				message: m.remove_saved_awards_on_save_message(),
				awardNames: removed,
				detail: m.removed_awards_consequence(),
				confirmText: m.remove_awards_and_save()
			}
		});
		return confirmed === true;
	}

	async function trySaveRobotEventsApiToken(): Promise<boolean> {
		try {
			if (removeRobotEventsApiToken) {
				await app.wrpcClient.robotevents.setRobotEventsApiToken.mutation({ token: '' });
				robotEventsApiTokenConfigured = false;
				removeRobotEventsApiToken = false;
				robotEventsApiToken = '';
				return true;
			}
			const token = robotEventsApiToken.trim();
			if (!token) return true;
			await app.wrpcClient.robotevents.setRobotEventsApiToken.mutation({ token });
			robotEventsApiTokenConfigured = true;
			robotEventsApiToken = '';
			return true;
		} catch (error) {
			console.error('Failed to save VEX Events API Token:', error);
			return false;
		}
	}

	function replaceAwardsForCurrentProgram() {
		const possibleGrades =
			getEventGradeLevelOptions(selectedProgram).find((grade) => grade.value === selectedEventGradeLevel)?.grades ?? [];
		awardOptions = getOfficialAwardOptionsList(selectedProgram, possibleGrades, judgeGuideVersion);
	}

	async function saveConnection(): Promise<boolean> {
		if (savingSection || !tokenPending) return false;
		savingSection = true;
		try {
			const tokenSaved = await trySaveRobotEventsApiToken();
			if (!tokenSaved) {
				app.addErrorNotice(m.vex_events_api_token_save_failed());
				return false;
			}
			app.addSuccessNotice(m.section_saved());
			return true;
		} finally {
			savingSection = false;
		}
	}

	async function saveSection(section: SetupSection): Promise<boolean> {
		if (savingSection) return false;
		const baseline = savedRoom();
		const live = app.getEssentialData();
		if (!baseline || !live || !app.isJudgesRoomJoined()) return false;
		if (section === 'event' && !eventStepReady) return false;
		if (section === 'judges' && judgeGroups.length === 0) return false;

		savingSection = true;
		try {
			const nextSelectedAwards = awardOptions.filter((award) => award.isSelected).map((award) => award.generateAward());
			const eventSelection = eventSaveSelection({
				baseline,
				live,
				event: { program: selectedProgram, eventGradeLevel: selectedEventGradeLevel },
				teams,
				awards: nextSelectedAwards
			});
			const writeEventAwards = section === 'event' && eventSelection.writeEventAwards;
			const eventTeamInfos = eventSelection.teamInfos;
			const groupTeamInfos = teams.map((team) => teamInfoOf(team, team.group));
			const nextAwards = section === 'awards' || writeEventAwards ? nextSelectedAwards : live.awards;
			const nextTeamInfos = section === 'event' ? eventTeamInfos : section === 'teams' ? groupTeamInfos : live.teamInfos;
			if ((section === 'event' || section === 'teams') && nextTeamInfos.length === 0 && live.teamInfos.length > 0) {
				app.addErrorNotice(m.import_kept_current_teams());
				return false;
			}
			const removed = removedTeams(nextTeamInfos, live.teamInfos);
			if (removed.length > 0) {
				const confirmed = await dialogs.showConfirmation({
					title: m.remove_teams_on_save_title(),
					message: m.remove_teams_on_save_message({ count: removed.length }),
					confirmText: m.remove_teams_and_save(),
					cancelText: m.cancel(),
					confirmButtonClass: 'danger'
				});
				if (!confirmed) return false;
			}

			if ((section === 'event' && writeEventAwards) || section === 'awards') {
				const confirmed = await confirmRemovedAwards(nextAwards, live);
				if (!confirmed) return false;
			}

			const teamIds = new Set(nextTeamInfos.map((team) => team.id));
			const essentialData = sectionEssentialData({
				section,
				live,
				event: {
					robotEventsSku,
					robotEventsEventId,
					divisionId,
					eventName,
					program: selectedProgram,
					eventGradeLevel: selectedEventGradeLevel
				},
				judging: {
					judgingMethod,
					notebookSubmissionMethod,
					notebookRubricScoreStep,
					interviewRubricScoreStep
				},
				accessControlEnabled,
				eventTeamInfos,
				groupTeamInfos,
				awards: nextSelectedAwards,
				writeEventAwards,
				judgeGroups: section === 'judges' ? serializeJudgeGroups(judgeGroups, teamIds) : judgeGroupsForSave(teamIds, live)
			});

			await app.wrpcClient.essential.updateEssentialData.mutation(essentialData);
			if (section === 'event' || section === 'teams') {
				const teamData = teamDataForEventSave(
					nextTeamInfos.map((team) => team.id),
					app.getAllTeamData(),
					live.notebookSubmissionMethod
				);
				await app.wrpcClient.team.updateAllTeamData.mutation(teamData);
			}
			if (section === 'judges') {
				const remainingGroupIds = new Set(essentialData.judgeGroups.map((group) => group.id));
				const nextJudges = judges.filter((judge) => remainingGroupIds.has(judge.groupId));
				await app.wrpcClient.judge.updateAllJudges.mutation(nextJudges);
				app.handleAllJudgesUpdate(nextJudges);
			}

			app.handleEssentialDataUpdate(essentialData);
			const enablingAccess = section === 'review' && accessControlEnabled && !wasAccessControlEnabled;
			savedSetup = app.getEssentialData() ?? essentialData;
			applyEssentialData(savedSetup);

			if (enablingAccess) {
				wasAccessControlEnabled = true;
				const accessLink = app.getJudgesRoomUrl();
				await dialogs.showCustom(AccessLinkVerifyDialog, {
					props: { accessLink },
					maxWidth: 'max-w-xl'
				});
			} else if (section === 'review') {
				wasAccessControlEnabled = accessControlEnabled;
			}

			app.addSuccessNotice(m.section_saved());
			return true;
		} catch (error) {
			console.error('Failed to save setup section:', error);
			const message = translateConnectionCloseReason(errorToString(error));
			if (message) app.addErrorNotice(message);
			return false;
		} finally {
			savingSection = false;
		}
	}

	async function confirmDiscard(): Promise<boolean> {
		if (!sectionDirty) return true;
		return dialogs.showConfirmation({
			title: m.discard_event_setup_changes_title(),
			message: m.discard_event_setup_changes_message(),
			confirmText: m.discard_changes(),
			cancelText: m.cancel(),
			confirmButtonClass: 'danger'
		});
	}

	async function openPage(page: SettingsPage) {
		if (page === currentPage) {
			navOpen = false;
			return;
		}
		const leavingDirty = pageDirty;
		const leavingToken = tokenPending && currentPage !== 'connection';
		if (!(await confirmDiscard())) return;
		const leaving = currentPage;
		changeSettingsPage({
			dirty: leavingDirty,
			restore: () => restorePage(leaving),
			show: () => {
				currentPage = page;
			}
		});
		if (leaving === 'connection' || leavingToken) {
			robotEventsApiToken = '';
			removeRobotEventsApiToken = false;
		}
		navOpen = false;
	}

	async function requestExit() {
		if (!(await confirmDiscard())) return;
		navOpen = false;
		if (app.isJudgesRoomJoined()) AppUI.appPhase = 'workspace';
	}

	function handleNavKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && navOpen) navOpen = false;
	}

	async function loadTokenStatus() {
		if (tokenStatusLoading) return;
		tokenStatusLoading = true;
		try {
			const status = await app.wrpcClient.robotevents.getRobotEventsApiTokenStatus.query();
			robotEventsApiTokenConfigured = status.configured;
			tokenStatus = 'ready';
		} catch (error) {
			console.error('Error loading VEX Events API Token status:', error);
			tokenStatus = 'failed';
		} finally {
			tokenStatusLoading = false;
		}
	}

	onMount(async () => {
		loadCurrentData();
		if (!app.getEssentialData() || !app.isJudgesRoomJoined()) {
			AppUI.appPhase = 'workspace';
			return;
		}
		await loadTokenStatus();
		loaded = true;
	});
</script>

<svelte:head>
	<title>{m.event_settings()} | Judges' Room</title>
</svelte:head>

<svelte:window onkeydown={handleNavKeydown} />

<div class={['flex min-h-screen flex-col bg-slate-100 md:flex-row', navOpen && 'overflow-hidden md:overflow-visible']}>
	<header
		bind:clientHeight={headerHeight}
		class="sticky top-0 z-50 flex items-center gap-3 border-b border-slate-200 bg-white p-4 md:hidden"
	>
		<button
			type="button"
			aria-label={m.menu()}
			aria-expanded={navOpen}
			aria-controls="event-settings-nav"
			onclick={() => (navOpen = !navOpen)}
			class="rounded-md border border-slate-300 bg-white p-2 text-slate-700 hover:bg-slate-50"
		>
			<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" />
			</svg>
		</button>
		<h1 class="text-xl font-bold text-gray-900">{m.event_settings()}</h1>
	</header>

	{#if navOpen}
		<button
			type="button"
			class="fixed inset-0 z-30 bg-black/40 md:hidden"
			aria-label={m.cancel()}
			onclick={() => (navOpen = false)}
		></button>
	{/if}

	<aside
		id="event-settings-nav"
		style:--event-settings-header-height="{headerHeight}px"
		class={[
			'fixed inset-y-0 left-0 z-40 w-64 shrink-0 overflow-auto border-r border-slate-200 bg-white transition-transform duration-200 max-md:top-(--event-settings-header-height,0px) md:sticky md:top-0 md:z-auto md:h-screen md:translate-x-0 md:visible',
			navOpen ? 'translate-x-0' : '-translate-x-full max-md:invisible'
		]}
	>
		<div class="space-y-4 p-4">
			<h1 class="hidden text-xl font-bold text-gray-900 md:block">{m.event_settings()}</h1>
			<button type="button" onclick={requestExit} class="text-sm font-medium text-slate-600 underline hover:text-slate-900">
				{m.back_to_judges_room()}
			</button>
			<nav class="flex flex-col gap-2">
				{#each pages as page (page.id)}
					<button
						type="button"
						aria-current={page.id === currentPage ? 'page' : undefined}
						onclick={() => void openPage(page.id)}
						class={[
							'rounded-md px-3 py-2 text-left text-sm font-medium whitespace-nowrap',
							page.id === currentPage ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
						]}
					>
						{page.label()}
					</button>
				{/each}
			</nav>
		</div>
	</aside>

	<main class="min-w-0 flex-1 p-4 md:p-8">
		{#if loaded}
			<div class="mx-auto max-w-5xl rounded-lg bg-white p-6 shadow-sm">
				{#if currentPage === 'event'}
					<EventPanel
						bind:robotEventsSku
						bind:robotEventsEventId
						bind:divisionId
						bind:divisionLabel
						bind:eventName
						bind:selectedProgram
						bind:selectedEventGradeLevel
						bind:teams
						bind:awardOptions
						{notebookSubmissionMethod}
						{judgeGuideVersion}
						{robotEventsApiToken}
						bind:importMethod
						bind:rosterStatus
						onAwardsReset={replaceAwardsForCurrentProgram}
						onSave={() => saveSection('event')}
						saveDisabled={!pageDirty || !eventStepReady}
					/>
				{:else if currentPage === 'judging'}
					<JudgingPanel
						bind:judgingMethod
						bind:notebookSubmissionMethod
						bind:notebookRubricScoreStep
						bind:interviewRubricScoreStep
						onSave={() => saveSection('judging')}
						saveDisabled={!pageDirty}
					/>
				{:else if currentPage === 'teams'}
					<TeamsPanel
						bind:teams
						{notebookSubmissionMethod}
						{judgeGuideVersion}
						{robotEventsSku}
						{robotEventsEventId}
						{divisionId}
						{robotEventsApiToken}
						onSave={() => saveSection('teams')}
						saveDisabled={!pageDirty}
						externalRosterRevision={settingsRosterRevision}
					/>
				{:else if currentPage === 'judges'}
					<JudgesPanel
						{teams}
						{judgingMethod}
						bind:judgeGroups
						bind:judges
						onSave={() => saveSection('judges')}
						saveDisabled={!pageDirty || judgeGroups.length === 0}
						rosterRevision={settingsRosterRevision}
					/>
				{:else if currentPage === 'awards'}
					<AwardsPanel
						{selectedProgram}
						{selectedEventGradeLevel}
						{judgeGuideVersion}
						bind:allAwardOptions={awardOptions}
						onSave={() => saveSection('awards')}
						saveDisabled={!pageDirty}
					/>
				{:else if currentPage === 'miscellaneous'}
					<MiscellaneousPanel bind:accessControlEnabled onSave={() => saveSection('review')} saveDisabled={!pageDirty} />
				{:else if currentPage === 'apiKeys'}
					<ApiKeysPanel />
				{:else if currentPage === 'connection' && showVexEventsConnectionForm(tokenStatus)}
					<VexEventsConnectionPanel
						configured={robotEventsApiTokenConfigured}
						bind:token={robotEventsApiToken}
						bind:remove={removeRobotEventsApiToken}
						onSave={saveConnection}
						saveDisabled={!tokenPending}
					/>
				{:else if currentPage === 'connection'}
					<div class="space-y-4">
						<h2 class="text-xl font-semibold text-gray-900">{m.vex_events_connection()}</h2>
						<p class="text-sm text-red-700">{m.vex_events_connection_status_failed()}</p>
						<button
							type="button"
							class={['primary', tokenStatusLoading && 'cursor-not-allowed opacity-50']}
							disabled={tokenStatusLoading}
							onclick={() => void loadTokenStatus()}
						>
							{tokenStatusLoading ? m.loading() : m.retry()}
						</button>
					</div>
				{/if}
			</div>
		{/if}
	</main>
</div>

<style lang="postcss">
	@reference 'tailwindcss';

	:global {
		body {
			@apply bg-slate-100;
		}
	}
</style>
