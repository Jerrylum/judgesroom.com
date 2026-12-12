<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { app, dialogs, subscriptions } from '#lib/index.svelte.ts';
	import JudgeRow from './JudgeRow.svelte';
	import TeamRow from './TeamRow.svelte';
	import EditIcon from '#lib/icon/EditIcon.svelte';
	import RowOverflowMenu from './RowOverflowMenu.svelte';
	import { JudgeGroupNameSchema, JudgeNameSchema } from '@judgesroom.com/protocol/src/judging';
	import { errorToString, generateUUID } from '#lib/utils.svelte.ts';
	import { getJudgeGroupTeamIds } from '#lib/judging.svelte.ts';

	interface Props {
		groupId: string;
		authTokensByJudgeId: Record<string, string>;
		searchQuery: string;
		selectedRowKey: string | null;
		onSelectRow: (rowKey: string | null) => void;
		onAccessLinksChanged?: () => void;
	}

	let { groupId, authTokensByJudgeId, searchQuery, selectedRowKey, onSelectRow, onAccessLinksChanged }: Props = $props();

	let newJudgeName = $state('');
	let adding = $state(false);
	let renaming = $state(false);
	let removing = $state(false);

	const judgingMethod = $derived(app.getEssentialData()?.judgingMethod);
	const isAssignedJudging = $derived(judgingMethod === 'assigned');
	const group = $derived(app.getAllJudgeGroups().find((g) => g.id === groupId));
	const groupName = $derived(group?.name ?? '');
	const judges = $derived(app.getExistingJudgesGroupedByGroup()[groupId] ?? []);
	const teamsById = $derived(app.getAllTeamInfoAndData());
	const submissionCaches = $derived(Object.values(subscriptions.allSubmissionCaches));
	const canReassign = $derived(isAssignedJudging && app.getAllJudgeGroups().length > 1);
	const canRemove = $derived(app.getAllJudgeGroups().length > 1);

	const teams = $derived.by(() => {
		if (!group || !judgingMethod) return [];
		return getJudgeGroupTeamIds(judgingMethod, group, submissionCaches)
			.map((teamId) => {
				const team = teamsById[teamId];
				if (!team) return null;
				const caches = submissionCaches.filter((cache) => cache.teamId === teamId && (isAssignedJudging || cache.judgeGroupId === groupId));
				return {
					teamId,
					teamNumber: team.number,
					teamName: team.name,
					notebookDone: caches.some((cache) => Boolean(cache.enrId)),
					interviewDone: caches.some((cache) => Boolean(cache.tiId)),
					notebookDevelopmentStatus: team.notebookDevelopmentStatus,
					absent: team.absent
				};
			})
			.filter((team): team is NonNullable<typeof team> => team !== null);
	});

	const normalizedQuery = $derived(searchQuery.trim().toLowerCase());

	const visibleJudges = $derived(judges.filter((judge) => !normalizedQuery || judge.name.toLowerCase().includes(normalizedQuery)));

	const visibleTeams = $derived(
		teams.filter(
			(team) =>
				!normalizedQuery || team.teamNumber.toLowerCase().includes(normalizedQuery) || team.teamName.toLowerCase().includes(normalizedQuery)
		)
	);

	const notebookDone = $derived(teams.filter((team) => team.notebookDone).length);
	const interviewDone = $derived(teams.filter((team) => team.interviewDone).length);
	const teamTotal = $derived(teams.length);

	const sectionVisible = $derived(
		Boolean(group) &&
			(!normalizedQuery || visibleJudges.length > 0 || visibleTeams.length > 0 || groupName.toLowerCase().includes(normalizedQuery))
	);

	async function renameGroup() {
		const nextName = await dialogs.showPrompt({
			title: m.rename_judge_group(),
			message: m.rename_judge_group_prompt(),
			defaultValue: groupName,
			confirmText: m.rename_judge_group(),
			cancelText: m.cancel()
		});
		if (nextName === null) return;
		const parsed = JudgeGroupNameSchema.safeParse(nextName.trim());
		if (!parsed.success) {
			app.addErrorNotice(parsed.error.issues[0]?.message ?? 'Invalid name');
			return;
		}
		if (parsed.data === group?.name) return;
		renaming = true;
		try {
			await app.wrpcClient.judgeGroup.updateJudgeGroup.mutation({ id: groupId, name: parsed.data });
		} catch (error) {
			console.error('Failed to rename judge group:', error);
			app.addErrorNotice(errorToString(error));
		} finally {
			renaming = false;
		}
	}

	async function removeGroup() {
		const confirmed = await dialogs.showConfirmation({
			title: m.remove_judge_group_confirm_title({ name: groupName }),
			message: m.remove_judge_group_confirm_message(),
			confirmText: m.remove_judge_group(),
			cancelText: m.cancel(),
			confirmButtonClass: 'danger'
		});
		if (!confirmed) return;

		removing = true;
		try {
			await app.wrpcClient.judgeGroup.removeJudgeGroup.mutation({ judgeGroupId: groupId });
		} catch (error) {
			console.error('Failed to remove judge group:', error);
			app.addErrorNotice(errorToString(error));
		} finally {
			removing = false;
		}
	}

	async function addJudge() {
		const parsed = JudgeNameSchema.safeParse(newJudgeName.trim());
		if (!parsed.success) {
			app.addErrorNotice(parsed.error.issues[0]?.message ?? 'Invalid name');
			return;
		}
		adding = true;
		try {
			await app.wrpcClient.judge.updateJudge.mutation({
				id: generateUUID(),
				name: parsed.data,
				groupId
			});
			newJudgeName = '';
			onAccessLinksChanged?.();
		} catch (error) {
			console.error('Failed to add judge:', error);
			app.addErrorNotice(errorToString(error));
		} finally {
			adding = false;
		}
	}
</script>

{#if sectionVisible}
	<section class="space-y-6 rounded-lg bg-white p-6 shadow-sm">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex min-w-0 items-center gap-1">
				<h3 class="truncate text-lg font-medium text-gray-900">{groupName}</h3>
				<button
					type="button"
					class="shrink-0 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50"
					aria-label={m.rename_judge_group()}
					title={m.rename_judge_group()}
					disabled={renaming || removing}
					onclick={() => {
						void renameGroup();
					}}
				>
					<EditIcon size={16} />
				</button>
				{#if canRemove}
					<RowOverflowMenu align="left">
						{#snippet children({ close })}
							<button
								type="button"
								role="menuitem"
								class="block text-red-600"
								disabled={removing}
								onclick={() => {
									close();
									void removeGroup();
								}}
							>
								{m.remove_judge_group()}
							</button>
						{/snippet}
					</RowOverflowMenu>
				{/if}
			</div>
			{#if isAssignedJudging}
				<p class="text-sm text-gray-600">
					{m.judge_group_progress({
						notebookDone: String(notebookDone),
						notebookTotal: String(teamTotal),
						interviewDone: String(interviewDone),
						interviewTotal: String(teamTotal)
					})}
				</p>
			{/if}
		</div>

		<div class="space-y-3">
			<h4 class="text-sm font-medium text-gray-900">{m.judges_section()}</h4>
			<div class="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
				{#each visibleJudges as judge (judge.id)}
					<JudgeRow
						rowKey={judge.id}
						selected={selectedRowKey === judge.id}
						onSelect={onSelectRow}
						name={judge.name}
						judgeId={judge.id}
						{groupId}
						authToken={authTokensByJudgeId[judge.id] ?? null}
						{onAccessLinksChanged}
					/>
				{/each}
			</div>
			<form
				class="mt-2 flex flex-wrap items-center gap-2"
				onsubmit={(event) => {
					event.preventDefault();
					void addJudge();
				}}
			>
				<input
					type="text"
					bind:value={newJudgeName}
					placeholder={m.add_judge_placeholder()}
					maxlength="100"
					class="classic min-w-0 flex-1"
					disabled={adding}
				/>
				<button type="submit" class="secondary tiny shrink-0" disabled={adding || !newJudgeName.trim()}>
					{m.add_judge()}
				</button>
			</form>
		</div>

		{#if isAssignedJudging || teams.length > 0}
			<div class="space-y-3">
				<h4 class="text-sm font-medium text-gray-900">{m.teams_section()}</h4>
				{#if visibleTeams.length === 0}
					<p class="text-sm text-gray-500">—</p>
				{:else}
					<div class="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
						{#each visibleTeams as team (team.teamId)}
							<TeamRow
								teamId={team.teamId}
								teamNumber={team.teamNumber}
								teamName={team.teamName}
								{groupId}
								notebookDone={team.notebookDone}
								interviewDone={team.interviewDone}
								notebookDevelopmentStatus={team.notebookDevelopmentStatus}
								absent={team.absent}
								{canReassign}
							/>
						{/each}
					</div>
				{/if}
			</div>
		{/if}
	</section>
{/if}
