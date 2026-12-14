<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { app, dialogs, subscriptions } from '#lib/index.svelte.ts';
	import { errorToString, generateUUID } from '#lib/utils.svelte.ts';
	import DenialIcon from '#lib/icon/DenialIcon.svelte';
	import JudgeGroupSection from './JudgeGroupSection.svelte';
	import UnassignedTeamsSection from './UnassignedTeamsSection.svelte';
	import JudgeGroupNav from './JudgeGroupNav.svelte';
	import {
		computeJudgesSearchPanelCounts,
		firstJudgesSearchPanelWithMatches,
		normalizeJudgesSearchQuery,
		panelSearchMatchCount,
		totalJudgesSearchMatches,
		type JudgesPanelSelection
	} from '#lib/judges-tab-search.ts';
	import { buildAccessLinksCsv, downloadTextFile } from '#lib/judges-csv.ts';
	import type { AccessLinks } from '@judgesroom.com/protocol/src/access';
	import { JudgeGroupNameSchema, MAX_JUDGE_GROUPS_PER_ROOM } from '@judgesroom.com/protocol/src/judging';
	import { dealTeamsAcrossGroups, getJudgeGroupTeamIds } from '#lib/judging.svelte.ts';
	import RosterSetupDialog from './RosterSetupDialog.svelte';
	import { onMount } from 'svelte';

	interface Props {
		isActive?: boolean;
	}

	let { isActive = false }: Props = $props();

	let searchQuery = $state('');
	let accessLinks = $state<AccessLinks | null>(null);
	let loadingLinks = $state(false);
	let selectedRowKey = $state<string | null>(null);
	let creatingGroup = $state(false);
	let assigningTeams = $state(false);
	let userSelectedPanel = $state<JudgesPanelSelection | null>(null);
	let lastAutoSwitchSearchQuery = $state('');

	function selectRow(rowKey: string | null) {
		selectedRowKey = rowKey;
	}

	function selectPanel(selection: JudgesPanelSelection) {
		userSelectedPanel = selection;
	}

	const accessControlEnabled = $derived(app.isAccessControlEnabled());
	const connectionState = $derived(app.getConnectionState());
	const isDisconnectedFromServer = $derived(connectionState !== 'connected');
	const judgeGroups = $derived(app.getAllJudgeGroups());
	const judgingMethod = $derived(app.getEssentialData()?.judgingMethod);
	const submissionCaches = $derived(Object.values(subscriptions.allSubmissionCaches));
	const judgesByGroup = $derived(app.getExistingJudgesGroupedByGroup());
	const canRandomlyAssign = $derived(judgingMethod === 'assigned' && judgeGroups.length > 0);

	const unassignedTeamCount = $derived.by(() => {
		if (judgingMethod !== 'assigned') return 0;
		const assignedIds = new Set(judgeGroups.flatMap((group) => group.assignedTeams));
		return Object.values(app.getAllTeamInfoAndData()).filter((team) => !assignedIds.has(team.id)).length;
	});

	const showUnassignedNav = $derived(judgingMethod === 'assigned' && unassignedTeamCount > 0);

	const groupNavItems = $derived.by(() => {
		if (!judgingMethod) return [];
		return judgeGroups.map((group) => ({
			id: group.id,
			name: group.name,
			judgeCount: judgesByGroup[group.id]?.length ?? 0,
			teamCount: getJudgeGroupTeamIds(judgingMethod, group, submissionCaches).length
		}));
	});

	const defaultPanelSelection = $derived.by((): JudgesPanelSelection | null => {
		if (showUnassignedNav) return { kind: 'unassigned' };
		const first = judgeGroups[0];
		if (first) return { kind: 'group', groupId: first.id };
		return null;
	});

	const selectedPanel = $derived.by((): JudgesPanelSelection | null => {
		const fallback = defaultPanelSelection;
		const chosen = userSelectedPanel;
		if (!chosen) return fallback;
		if (chosen.kind === 'unassigned') {
			return showUnassignedNav ? chosen : fallback;
		}
		if (!judgeGroups.some((group) => group.id === chosen.groupId)) {
			return fallback;
		}
		return chosen;
	});

	const normalizedSearchQuery = $derived(normalizeJudgesSearchQuery(searchQuery));
	const searchActive = $derived(normalizedSearchQuery.length > 0);

	const judgesSearchPanelCounts = $derived.by(() => {
		if (!judgingMethod) return { unassigned: 0, byGroupId: {} };
		const teamsById = app.getAllTeamInfoAndData();
		const teamsByGroupId: Record<string, { teamNumber: string; teamName: string }[]> = {};
		for (const group of judgeGroups) {
			teamsByGroupId[group.id] = getJudgeGroupTeamIds(judgingMethod, group, submissionCaches)
				.map((teamId) => teamsById[teamId])
				.filter((team): team is NonNullable<typeof team> => team !== undefined)
				.map((team) => ({ teamNumber: team.number, teamName: team.name }));
		}
		const assignedIds = new Set(judgeGroups.flatMap((group) => group.assignedTeams));
		const unassignedTeams = Object.values(teamsById)
			.filter((team) => !assignedIds.has(team.id))
			.map((team) => ({ teamNumber: team.number, teamName: team.name }));
		return computeJudgesSearchPanelCounts({
			normalizedQuery: normalizedSearchQuery,
			showUnassigned: showUnassignedNav,
			judgeGroups,
			judgesByGroup,
			teamsByGroupId,
			unassignedTeams
		});
	});

	const selectedPanelSearchMatches = $derived(panelSearchMatchCount(selectedPanel, judgesSearchPanelCounts));
	const totalSearchMatches = $derived(totalJudgesSearchMatches(judgesSearchPanelCounts));

	function clearSearch() {
		searchQuery = '';
		lastAutoSwitchSearchQuery = '';
	}

	$effect(() => {
		const query = normalizedSearchQuery;
		if (!query) {
			lastAutoSwitchSearchQuery = '';
			return;
		}
		if (query === lastAutoSwitchSearchQuery) return;
		lastAutoSwitchSearchQuery = query;
		if (panelSearchMatchCount(selectedPanel, judgesSearchPanelCounts) > 0) return;
		const next = firstJudgesSearchPanelWithMatches(judgesSearchPanelCounts, judgeGroups, showUnassignedNav);
		if (next) userSelectedPanel = next;
	});

	const authTokensByJudgeId = $derived.by(() => {
		const map: Record<string, string> = {};
		for (const judge of accessLinks?.judges ?? []) {
			map[judge.judgeId] = judge.authToken;
		}
		return map;
	});

	async function loadAccessLinks() {
		if (!accessControlEnabled) {
			accessLinks = null;
			return;
		}
		loadingLinks = true;
		try {
			accessLinks = await app.wrpcClient.access.listAccessLinks.query();
		} catch (error) {
			console.error('Failed to load access links:', error);
			accessLinks = null;
			app.addErrorNotice(errorToString(error));
		} finally {
			loadingLinks = false;
		}
	}

	function openRosterSetup() {
		void dialogs.showCustom(RosterSetupDialog, { props: {}, maxWidth: 'max-w-xl' });
	}

	async function randomlyAssignTeams() {
		const confirmed = await dialogs.showConfirmation({
			title: m.randomly_assign_teams(),
			message: m.randomly_assign_teams_confirm_message(),
			confirmText: m.randomly_assign_teams(),
			cancelText: m.cancel(),
			confirmButtonClass: 'danger'
		});
		if (!confirmed) return;

		const teams = Object.values(app.getAllTeamInfoAndData());
		if (teams.length === 0 || judgeGroups.length === 0) return;

		assigningTeams = true;
		try {
			const assignments = dealTeamsAcrossGroups(
				teams.map((team) => ({ ...team })),
				judgeGroups.map((group) => ({ id: group.id, name: group.name }))
			);
			await app.wrpcClient.judgeGroup.randomlyAssignTeams.mutation({ assignments });
			if (unassignedTeamCount === 0 && judgeGroups[0]) {
				userSelectedPanel = { kind: 'group', groupId: judgeGroups[0].id };
			}
		} catch (error) {
			console.error('Failed to randomly assign teams:', error);
			app.addErrorNotice(errorToString(error));
		} finally {
			assigningTeams = false;
		}
	}

	async function addJudgeGroup() {
		if (judgeGroups.length >= MAX_JUDGE_GROUPS_PER_ROOM) {
			app.addErrorNotice(m.too_many_judge_groups({ count: MAX_JUDGE_GROUPS_PER_ROOM }));
			return;
		}

		const nextName = await dialogs.showPrompt({
			title: m.add_group(),
			message: m.add_judge_group_prompt(),
			defaultValue: `Group ${judgeGroups.length + 1}`,
			confirmText: m.add_group(),
			cancelText: m.cancel()
		});
		if (nextName === null) return;

		const parsed = JudgeGroupNameSchema.safeParse(nextName.trim());
		if (!parsed.success) {
			app.addErrorNotice(parsed.error.issues[0]?.message ?? 'Invalid name');
			return;
		}

		const newGroupId = generateUUID();
		creatingGroup = true;
		try {
			await app.wrpcClient.judgeGroup.createJudgeGroup.mutation({ id: newGroupId, name: parsed.data });
			userSelectedPanel = { kind: 'group', groupId: newGroupId };
		} catch (error) {
			console.error('Failed to create judge group:', error);
			app.addErrorNotice(errorToString(error));
		} finally {
			creatingGroup = false;
		}
	}

	function downloadCsv() {
		if (!accessLinks) return;
		const groupsById = Object.fromEntries(judgeGroups.map((group) => [group.id, group.name]));
		const judges = app.getAllJudges();
		const rows = [
			{
				role: m.judge_advisor(),
				name: m.judge_advisor(),
				group: '',
				accessLink: app.getJudgesRoomUrl(accessLinks.judgeAdvisorAuthToken)
			},
			...accessLinks.judges.map((judge) => {
				const rosterJudge = judges.find((j) => j.id === judge.judgeId);
				return {
					role: m.judge(),
					name: judge.name,
					group: rosterJudge ? (groupsById[rosterJudge.groupId] ?? '') : '',
					accessLink: app.getJudgesRoomUrl(judge.authToken)
				};
			})
		];
		downloadTextFile('judges-access-links.csv', buildAccessLinksCsv(rows));
	}

	onMount(() => {
		void loadAccessLinks();
	});

	$effect(() => {
		if (!isActive) return;
		app.retainDeviceList();
		return () => {
			app.releaseDeviceList();
		};
	});
</script>

<div class="flex h-full flex-col gap-2 overflow-y-auto p-2 md:gap-4 md:overflow-hidden md:p-6">
	<div class="shrink-0 rounded-lg bg-white p-4 shadow-sm md:p-6">
		<div class="flex flex-col items-start justify-between gap-3 sm:flex-row">
			<div class="min-w-0">
				<h2 class="text-lg font-medium text-gray-900">{m.judges_tab_title()}</h2>
				<p class="mt-1 text-sm text-gray-600">{m.judges_tab_description()}</p>
			</div>
			<div class="flex shrink-0 flex-wrap gap-2">
				<button type="button" class="primary tiny" onclick={openRosterSetup}>{m.setup_with_ai()}</button>
				{#if canRandomlyAssign}
					<button type="button" class="secondary tiny" onclick={() => void randomlyAssignTeams()} disabled={assigningTeams}>
						{m.randomly_assign_teams()}
					</button>
				{/if}
				<button type="button" class="secondary tiny" onclick={() => void addJudgeGroup()} disabled={creatingGroup}>
					{m.add_group()}
				</button>
				{#if accessControlEnabled}
					<button
						type="button"
						class="primary tiny"
						title={m.download_access_links_csv_hint()}
						onclick={downloadCsv}
						disabled={!accessLinks || loadingLinks}
					>
						{m.download_access_links_csv()}
					</button>
				{/if}
			</div>
		</div>

		<div class="mt-3 max-w-sm">
			<input
				id="judges-search"
				type="search"
				bind:value={searchQuery}
				placeholder={m.search_judges_and_teams()}
				aria-label={m.search_judges_and_teams()}
				class={[
					'classic block w-full text-sm',
					searchActive ? 'ring-2 ring-slate-400' : ''
				].join(' ')}
			/>
		</div>

		{#if isDisconnectedFromServer}
			<div class="mt-3 flex items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
				<DenialIcon />
				<span class="font-medium">{m.connection_error()}:</span>
				<span>{m.you_are_disconnected_from_the_server()}</span>
			</div>
		{/if}
	</div>

	<div class="flex flex-col rounded-lg bg-white shadow-sm md:min-h-0 md:flex-1 md:overflow-hidden">
		<div class="flex flex-col gap-3 md:min-h-0 md:flex-1 md:flex-row md:gap-0 md:overflow-hidden">
			<aside
				class="shrink-0 border-b border-slate-200 p-3 md:w-60 md:overflow-auto md:border-r md:border-b-0 md:p-4 lg:w-64"
			>
				<p class="mb-2 hidden text-xs font-semibold tracking-wide text-slate-500 uppercase md:block">{m.judge_groups()}</p>
				<JudgeGroupNav
					selected={selectedPanel}
					onSelect={selectPanel}
					showUnassigned={showUnassignedNav}
					unassignedCount={unassignedTeamCount}
					groups={groupNavItems}
					searchActive={searchActive}
					unassignedSearchMatches={judgesSearchPanelCounts.unassigned}
					groupSearchMatches={judgesSearchPanelCounts.byGroupId}
				/>
			</aside>

			<main class="p-4 md:min-h-0 md:flex-1 md:overflow-auto md:p-6">
				{#if searchActive && totalSearchMatches === 0}
					<div class="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
						<p>{m.judges_search_no_matches_anywhere({ query: searchQuery.trim() })}</p>
						<button type="button" class="secondary tiny mt-2" onclick={clearSearch}>{m.judges_search_clear()}</button>
					</div>
				{:else if searchActive && selectedPanelSearchMatches === 0}
					<div class="space-y-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
						<p>{m.judges_search_no_matches_in_panel({ query: searchQuery.trim() })}</p>
						<button type="button" class="secondary tiny" onclick={clearSearch}>{m.judges_search_clear()}</button>
					</div>
				{:else if selectedPanel?.kind === 'unassigned'}
					<UnassignedTeamsSection {searchQuery} bare />
				{:else if selectedPanel?.kind === 'group'}
					<JudgeGroupSection
						groupId={selectedPanel.groupId}
						{authTokensByJudgeId}
						{searchQuery}
						{selectedRowKey}
						onSelectRow={selectRow}
						onAccessLinksChanged={loadAccessLinks}
						detailMode
					/>
				{:else if judgingMethod === 'assigned' && judgeGroups.length === 0}
					<p class="text-sm text-gray-600">{m.no_judge_groups_to_assign()}</p>
				{:else}
					<p class="text-sm text-gray-600">{m.judges_nav_select_group()}</p>
				{/if}
			</main>
		</div>
	</div>
</div>