<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import JudgeGroup from './JudgeGroup.svelte';
	import TeamPlate from './TeamPlate.svelte';
	import { dndzone, SOURCES, TRIGGERS } from 'svelte-dnd-action';
	import { flip } from 'svelte/animate';
	import { tick, untrack } from 'svelte';
	import {
		EditingJudgeGroup,
		createJudgeFromString,
		randomlyAssignTeamsToGroups,
		getJudgesInGroup
	} from '#lib/judging.svelte.ts';
	import { EditingTeamList, type TeamInfoAndData } from '#lib/team.svelte.ts';
	import { MAX_JUDGE_GROUPS_PER_ROOM, MAX_JUDGES_PER_ROOM, type JudgingMethod, type Judge } from '@judgesroom.com/protocol/src/judging';
	import { app, dialogs } from '#lib/index.svelte.ts';

	interface Props {
		teams: TeamInfoAndData[];
		judgingMethod: JudgingMethod;
		judgeGroups: EditingJudgeGroup[];
		judges: Judge[];
		onSave: () => Promise<boolean>;
		saveDisabled: boolean;
		rosterRevision?: number;
	}

	let {
		teams,
		judgingMethod,
		judgeGroups = $bindable(),
		judges = $bindable(),
		onSave,
		saveDisabled,
		rosterRevision = 0
	}: Props = $props();

	let selectedItems = $state(new EditingTeamList());
	let activeZoneId = $state('');
	let saving = $state(false);
	let seenRosterRevision = -1;

	const allTeamsHaveSameGrade = $derived(teams.every((team) => team.grade === teams[0]?.grade));
	const unassignedZoneId = 'unassigned-teams';
	const showAssignedTeams = $derived(judgingMethod === 'assigned');
	const canDeleteGroup = $derived(judgeGroups.length > 1);

	function currentUnassignedTeams(): TeamInfoAndData[] {
		const assignedIds = new Set(judgeGroups.flatMap((group) => group.assignedTeams.map((team) => team.id)));
		return teams.filter((team) => !assignedIds.has(team.id));
	}

	let unassignedTeams = $state<TeamInfoAndData[]>(currentUnassignedTeams());

	function rebuildUnassignedTeams() {
		unassignedTeams = currentUnassignedTeams();
	}

	$effect(() => {
		const revision = rosterRevision;
		if (revision === seenRosterRevision) return;
		seenRosterRevision = revision;
		untrack(() => {
			rebuildUnassignedTeams();
		});
	});

	interface DropEvent {
		detail: {
			items: TeamInfoAndData[];
			info: {
				trigger: string;
				source: string;
				id: string;
			};
		};
	}

	function handleTeamConsider(event: DropEvent) {
		const {
			items: newItems,
			info: { trigger, source, id }
		} = event.detail;

		if (source !== SOURCES.KEYBOARD) {
			if (selectedItems.length && trigger === TRIGGERS.DRAG_STARTED) {
				if (selectedItems.includes(id)) {
					selectedItems.removeById(id);
					tick().then(() => {
						unassignedTeams = newItems.filter((item: TeamInfoAndData) => !selectedItems.includes(item.id));
					});
				} else {
					selectedItems = new EditingTeamList();
				}
			}
		}

		if (trigger === TRIGGERS.DRAG_STOPPED) selectedItems = new EditingTeamList();
		unassignedTeams = newItems;
	}

	function transformDraggedElement(el: HTMLElement | undefined) {
		if (el && !el.getAttribute('data-selected-items-count') && selectedItems.length) {
			el.setAttribute('data-selected-items-count', String(selectedItems.length + 1));
		}
	}

	function handleTeamDrop(event: DropEvent) {
		let {
			items: newItems,
			info: { trigger, source, id }
		} = event.detail;

		if (selectedItems.length) {
			if (trigger === TRIGGERS.DROPPED_INTO_ANOTHER) {
				unassignedTeams = newItems.filter((item: TeamInfoAndData) => !selectedItems.includes(item.id));
			} else if (trigger === TRIGGERS.DROPPED_INTO_ZONE || trigger === TRIGGERS.DROPPED_OUTSIDE_OF_ANY) {
				tick().then(() => {
					const idx = newItems.findIndex((item: TeamInfoAndData) => item.id === id);
					const sidx = Math.max(selectedItems.findIndex(id), 0);
					newItems = newItems.filter((item: TeamInfoAndData) => !selectedItems.includes(item.id));
					newItems.splice(idx - sidx, 0, ...selectedItems);
					unassignedTeams = newItems;
					activeZoneId = unassignedZoneId;
					if (source !== SOURCES.KEYBOARD) selectedItems = new EditingTeamList();
				});
			}
		} else {
			unassignedTeams = newItems;
		}
	}

	function handleMaybeSelect(teamId: string, event: MouseEvent | KeyboardEvent) {
		event.preventDefault();
		event.stopPropagation();

		if (activeZoneId !== unassignedZoneId) {
			selectedItems = new EditingTeamList();
			activeZoneId = unassignedZoneId;
		}

		if (selectedItems.includes(teamId)) {
			selectedItems.removeById(teamId);
		} else {
			selectedItems.push(unassignedTeams.find((team) => team.id === teamId)!);
		}
	}

	function addJudgeGroup() {
		if (judgeGroups.length >= MAX_JUDGE_GROUPS_PER_ROOM) {
			app.addErrorNotice(m.too_many_judge_groups({ count: MAX_JUDGE_GROUPS_PER_ROOM }));
			return;
		}
		judgeGroups.push(new EditingJudgeGroup(`Group ${judgeGroups.length + 1}`));
	}

	async function deleteJudgeGroup(groupId: string) {
		if (judgeGroups.length <= 1) return;

		const confirmed = await dialogs.showConfirmation({
			title: m.delete_judge_group(),
			message: m.delete_judge_group_message(),
			confirmText: m.delete_group(),
			cancelText: m.cancel(),
			confirmButtonClass: 'danger'
		});
		if (!confirmed) return;

		const index = judgeGroups.findIndex((group) => group.id === groupId);
		if (index > -1) {
			const group = judgeGroups[index];
			judgeGroups.splice(index, 1);
			judgeGroups = [...judgeGroups];
			judges = judges.filter((judge) => judge.groupId !== group.id);
			rebuildUnassignedTeams();
		}
	}

	function addJudgesToGroup(groupId: string, judgeNames: string[]) {
		if (judges.length + judgeNames.length > MAX_JUDGES_PER_ROOM) {
			app.addErrorNotice(m.too_many_judges({ count: MAX_JUDGES_PER_ROOM }));
			return;
		}
		judgeNames.forEach((name) => {
			judges.push(createJudgeFromString(name, groupId));
		});
	}

	async function removeJudgeFromGroup(judgeId: string) {
		const confirmed = await dialogs.showConfirmation({
			title: m.remove_judge_title(),
			message: m.remove_judge_message(),
			confirmText: m.remove_judge_confirm(),
			cancelText: m.cancel(),
			confirmButtonClass: 'danger'
		});
		if (!confirmed) return;
		judges = judges.filter((judge) => judge.id !== judgeId);
	}

	function renameJudge(judgeId: string, name: string) {
		judges = judges.map((judge) => (judge.id === judgeId ? { ...judge, name } : judge));
	}

	async function randomlyAssignTeams() {
		const confirmed = await dialogs.showConfirmation({
			title: m.randomly_assign_teams(),
			message: m.randomly_assign_teams_confirm_message(),
			confirmText: m.randomly_assign_teams(),
			cancelText: m.cancel()
		});
		if (!confirmed) return;

		randomlyAssignTeamsToGroups(teams, judgeGroups);
		rebuildUnassignedTeams();
	}

	async function handleSave() {
		if (saving || saveDisabled) return;
		saving = true;
		try {
			await onSave();
		} finally {
			saving = false;
		}
	}

	const flipDurationMs = 200;
</script>

<div class="space-y-6">
	<div class="flex items-start justify-between gap-4">
		<div>
			<h2 class="text-xl font-semibold text-gray-900">{m.settings_judges()}</h2>
			<p class="mt-1 text-sm text-gray-600">{m.settings_judges_description()}</p>
		</div>
		<div class="flex shrink-0 items-center gap-2">
			<button type="button" class="secondary shrink-0" onclick={addJudgeGroup}>{m.add_group()}</button>
			{#if judgingMethod === 'assigned'}
				<button type="button" class="secondary shrink-0" onclick={() => void randomlyAssignTeams()}>
					{m.randomly_assign_teams()}
				</button>
			{/if}
		</div>
	</div>

	<div class="space-y-4">
		<h3 class="text-lg font-medium text-gray-800">{m.judge_groups()}</h3>
		<div class="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
			{#each judgeGroups as judgeGroup, index (judgeGroup.id)}
				<JudgeGroup
					bind:judgeGroup={judgeGroups[index]}
					bind:selectedItems
					bind:activeZoneId
					onDeleteGroup={deleteJudgeGroup}
					showGrade={!allTeamsHaveSameGrade}
					{showAssignedTeams}
					judges={getJudgesInGroup(judges, judgeGroup.id)}
					onAddJudges={(judgeNames) => addJudgesToGroup(judgeGroup.id, judgeNames)}
					onRemoveJudge={removeJudgeFromGroup}
					onRenameJudge={renameJudge}
					{transformDraggedElement}
					canDelete={canDeleteGroup}
				/>
			{/each}
		</div>
	</div>

	{#if showAssignedTeams}
		<div class="space-y-4">
			<h3 class="text-lg font-medium text-gray-800">
				{m.available_teams({ count: unassignedTeams.length })}
			</h3>

			{#if unassignedTeams.length > 0}
				<div class="text-sm text-gray-600">{m.drag_and_drop_teams_description()}</div>
			{:else}
				<div class="rounded-lg bg-green-50 p-4 text-green-700">✓ {m.all_active_teams_assigned_to_judge_groups()}</div>
			{/if}

			<div
				class={[
					'grid min-h-[120px] grid-cols-1 gap-2 rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 p-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
					{ hidden: unassignedTeams.length === 0 }
				]}
				use:dndzone={{
					items: unassignedTeams,
					flipDurationMs,
					transformDraggedElement,
					dropTargetStyle: { outline: '1px solid #EEE' }
				}}
				onconsider={handleTeamConsider}
				onfinalize={handleTeamDrop}
			>
				{#each unassignedTeams as team (team.id)}
					<div
						animate:flip={{ duration: flipDurationMs }}
						class={['draggable-team-card relative', { selected: selectedItems.includes(team.id) }]}
						oncontextmenu={(event) => handleMaybeSelect(team.id, event)}
						role="button"
						tabindex="0"
					>
						<TeamPlate {team} showGrade={!allTeamsHaveSameGrade} />
					</div>
				{/each}

				{#if unassignedTeams.length === 0}
					<div class="flex h-full items-center justify-center text-gray-500">
						<p class="text-sm">{m.all_teams_assigned_to_judge_groups()}</p>
					</div>
				{/if}
			</div>
		</div>
	{/if}

	{#if showAssignedTeams && judgeGroups.length > 0 && unassignedTeams.length > 0}
		<div class="rounded border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-700">
			{m.unassigned_teams_can_be_assigned_later()}
		</div>
	{/if}

	<div class="flex justify-end pt-4">
		<button
			type="button"
			onclick={() => void handleSave()}
			class={['primary', (saving || saveDisabled) && 'cursor-not-allowed opacity-50']}
			disabled={saving || saveDisabled}
		>
			{saving ? m.saving() : m.save_section()}
		</button>
	</div>
</div>

<style lang="postcss">
	@reference 'tailwindcss';

	.draggable-team-card.selected {
		@apply opacity-80;

		:global(> *) {
			@apply bg-blue-50 outline-2 outline-blue-500;
		}

		:global(&[data-selected-items-count]::after) {
			@apply absolute -top-3 -right-3 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-blue-500 p-1 text-xs font-bold text-white content-[attr(data-selected-items-count)];
		}
	}
</style>
