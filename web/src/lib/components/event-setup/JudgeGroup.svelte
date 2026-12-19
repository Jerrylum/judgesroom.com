<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import JudgeCard from './JudgeCard.svelte';
	import TeamPlate from './TeamPlate.svelte';
	import { dndzone, SOURCES, TRIGGERS } from 'svelte-dnd-action';
	import { flip } from 'svelte/animate';
	import { type EditingJudgeGroup, parseJudgeNamesFromInput } from '#lib/judging.svelte.ts';
	import { type TeamInfoAndData, EditingTeamList } from '#lib/team.svelte.ts';
	import { JudgeGroupNameSchema, type Judge } from '@judgesroom.com/protocol/src/judging';
	import EditIcon from '#lib/icon/EditIcon.svelte';
	import TrashBinIcon from '#lib/icon/TrashBinIcon.svelte';
	import { app } from '#lib/index.svelte.ts';
	import { tick, untrack } from 'svelte';

	interface Props {
		judgeGroup: EditingJudgeGroup;
		selectedItems: EditingTeamList;
		activeZoneId: string;
		onDeleteGroup: (groupId: string) => void;
		showGrade: boolean;
		showAssignedTeams: boolean;
		judges: Judge[];
		onAddJudges: (judgeNames: string[]) => void;
		onRemoveJudge: (judgeId: string) => void;
		onRenameJudge: (judgeId: string, name: string) => void;
		transformDraggedElement: (el: HTMLElement | undefined) => void;
		canDelete: boolean;
	}

	let {
		judgeGroup = $bindable(),
		selectedItems = $bindable(),
		activeZoneId = $bindable(),
		onDeleteGroup,
		showGrade,
		showAssignedTeams,
		judges,
		onAddJudges,
		onRemoveJudge,
		onRenameJudge,
		transformDraggedElement,
		canDelete
	}: Props = $props();

	let isEditingName = $state(false);
	let editingName = $state(untrack(() => judgeGroup.name));
	let newJudgesText = $state('');

	const zoneId = $derived(`judge-zone-${judgeGroup.id}`);

	function startEditingName() {
		isEditingName = true;
		editingName = judgeGroup.name;
	}

	function saveGroupName() {
		const parsed = JudgeGroupNameSchema.safeParse(editingName.trim());
		if (!parsed.success) {
			app.addErrorNotice(parsed.error.issues[0]?.message ?? 'Invalid name');
			editingName = judgeGroup.name;
			isEditingName = false;
			return;
		}
		if (parsed.data !== judgeGroup.name) {
			judgeGroup.name = parsed.data;
		}
		isEditingName = false;
	}

	function cancelEditingName() {
		isEditingName = false;
		editingName = judgeGroup.name;
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			saveGroupName();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			cancelEditingName();
		}
	}

	function addJudges() {
		if (!newJudgesText.trim()) return;

		const judgeNames = parseJudgeNamesFromInput(newJudgesText);
		if (judgeNames.length > 0) {
			onAddJudges(judgeNames);
			newJudgesText = '';
		}
	}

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
						judgeGroup.assignedTeams = newItems.filter((item: TeamInfoAndData) => !selectedItems.includes(item.id));
					});
				} else {
					selectedItems = new EditingTeamList();
				}
			}
		}

		if (trigger === TRIGGERS.DRAG_STOPPED) selectedItems = new EditingTeamList();
		judgeGroup.assignedTeams = newItems;
	}

	function handleTeamDrop(event: DropEvent) {
		let {
			items: newItems,
			info: { trigger, source, id }
		} = event.detail;

		if (selectedItems.length) {
			if (trigger === TRIGGERS.DROPPED_INTO_ANOTHER) {
				judgeGroup.assignedTeams = newItems.filter((item: TeamInfoAndData) => !selectedItems.includes(item.id));
			} else if (trigger === TRIGGERS.DROPPED_INTO_ZONE || trigger === TRIGGERS.DROPPED_OUTSIDE_OF_ANY) {
				tick().then(() => {
					const idx = newItems.findIndex((item: TeamInfoAndData) => item.id === id);
					const sidx = Math.max(selectedItems.findIndex(id), 0);
					newItems = newItems.filter((item: TeamInfoAndData) => !selectedItems.includes(item.id));
					newItems.splice(idx - sidx, 0, ...selectedItems);
					judgeGroup.assignedTeams = newItems;
					activeZoneId = zoneId;
					if (source !== SOURCES.KEYBOARD) selectedItems = new EditingTeamList();
				});
			}
		} else {
			judgeGroup.assignedTeams = newItems;
		}
	}

	function handleMaybeSelect(teamId: string, event: MouseEvent | KeyboardEvent) {
		event.preventDefault();
		event.stopPropagation();

		if (activeZoneId !== zoneId) {
			selectedItems = new EditingTeamList();
			activeZoneId = zoneId;
		}

		if (selectedItems.includes(teamId)) {
			selectedItems.removeById(teamId);
		} else {
			selectedItems.push(judgeGroup.assignedTeams.find((item) => item.id === teamId)!);
		}
	}

	const flipDurationMs = 200;
</script>

<div class="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
	<div class="mb-4 flex items-center justify-between">
		<div class="flex flex-1 items-center gap-2">
			{#if isEditingName}
				<input
					type="text"
					bind:value={editingName}
					onblur={saveGroupName}
					onkeydown={handleKeydown}
					maxlength="100"
					class="h-8 flex-1 rounded border border-gray-300 px-2 py-1 text-sm focus:border-blue-500 focus:ring-blue-500"
				/>
			{:else}
				<button
					type="button"
					onclick={startEditingName}
					class="flex h-8 flex-1 items-center gap-1 rounded px-2 py-1 text-sm font-medium text-gray-900 hover:bg-gray-100"
					title={m.rename_judge_group()}
				>
					<span class="truncate">{judgeGroup.name}</span>
					<EditIcon class="h-3 w-3 text-gray-400" />
				</button>
			{/if}
		</div>

		{#if canDelete}
			<button
				type="button"
				onclick={() => onDeleteGroup(judgeGroup.id)}
				class="ml-2 rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"
				title={m.delete_group()}
			>
				<TrashBinIcon />
			</button>
		{/if}
	</div>

	<div class="mb-4 space-y-3">
		<h4 class="text-sm font-medium text-gray-800">{m.judges({ count: judges.length })}</h4>

		{#if judges.length > 0}
			<div class="space-y-2">
				{#each judges as judge (judge.id)}
					<JudgeCard {judge} {onRemoveJudge} {onRenameJudge} />
				{/each}
			</div>
		{/if}

		<div class="space-y-2">
			<textarea
				bind:value={newJudgesText}
				placeholder={m.enter_judge_names_placeholder()}
				rows="2"
				class="w-full resize-none rounded border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-blue-500"
			></textarea>
			<button type="button" onclick={addJudges} disabled={!newJudgesText.trim()} class="primary tiny">{m.add_judges()}</button>
		</div>
	</div>

	{#if showAssignedTeams}
		<div class="space-y-3">
			<h4 class="text-sm font-medium text-gray-800">
				{m.assigned_teams({ count: judgeGroup.assignedTeams.length })}
			</h4>

			<div class="relative">
				<div
					class={[
						'grid max-h-[360px] min-h-[96px] grid-cols-1 gap-2 overflow-y-auto rounded border-2 border-dashed border-gray-200 bg-gray-50 p-2',
						{
							'border-blue-300': activeZoneId === judgeGroup.id,
							'bg-blue-50': activeZoneId === judgeGroup.id
						}
					]}
					use:dndzone={{
						items: judgeGroup.assignedTeams,
						flipDurationMs,
						transformDraggedElement,
						dropTargetStyle: { outline: '1px solid #EEE' }
					}}
					onconsider={handleTeamConsider}
					onfinalize={handleTeamDrop}
				>
					{#each judgeGroup.assignedTeams as team (team.id)}
						<div
							animate:flip={{ duration: flipDurationMs }}
							class={['draggable-team-card relative', { selected: selectedItems.includes(team.id) }]}
							oncontextmenu={(event) => handleMaybeSelect(team.id, event)}
							role="button"
							tabindex="0"
						>
							<TeamPlate {team} {showGrade} />
						</div>
					{/each}
				</div>

				{#if judgeGroup.assignedTeams.length === 0}
					<div class="pointer-events-none absolute inset-0 select-none">
						<div class="flex h-full items-center justify-center text-gray-400">
							<p class="text-sm">{m.drop_teams_here()}</p>
						</div>
					</div>
				{/if}
			</div>
		</div>
	{/if}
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
