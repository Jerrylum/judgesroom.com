<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import CustomAwardDialog from './CustomAwardDialog.svelte';
	import { dialogs } from '#lib/index.svelte.ts';
	import { getOfficialAwardOptionsList, type AwardOptions } from '#lib/award.svelte.ts';
	import { isExcellenceAward, isDesignAward, type AwardType, type Program } from '@judgesroom.com/protocol/src/award';
	import type { EventGradeLevel } from '@judgesroom.com/protocol/src/event';
	import { getEventGradeLevelOptions } from '#lib/event.svelte.ts';
	import ExcellenceAwardOptions from './ExcellenceAwardOptions.svelte';
	import DesignAwardOptions from './DesignAwardOptions.svelte';
	import AwardSelectionColumn from './AwardSelectionColumn.svelte';
	import TeamGroupsStep from './TeamGroupsStep.svelte';
	import type { TeamInfoAndData } from '#lib/team.svelte.ts';
	import { onDestroy, tick, untrack } from 'svelte';
	import { gtag } from '#lib/index.svelte.ts';

	gtag('event', 'award_selection_step_loaded');

	interface Props {
		selectedProgram: Program;
		selectedEventGradeLevel: EventGradeLevel;
		allAwardOptions: AwardOptions[];
		teams: TeamInfoAndData[];
		onNext: () => void;
		onPrev: () => void;
		onSave?: () => Promise<boolean>;
		doneLabel?: string;
	}

	type DropEvent = CustomEvent<{ items: AwardOptions[] }>;

	let {
		selectedProgram,
		selectedEventGradeLevel,
		allAwardOptions = $bindable(),
		teams = $bindable(),
		onNext,
		onPrev,
		onSave,
		doneLabel
	}: Props = $props();

	let saving = $state(false);

	const gradeOptions = $derived(getEventGradeLevelOptions(selectedProgram));
	const possibleGrades = $derived(gradeOptions.find((g) => g.value === selectedEventGradeLevel)?.grades ?? []);

	let excellenceAward = $state<AwardOptions[]>([]);
	let designAward = $state<AwardOptions[]>([]);
	let localState = $state<Record<AwardType, AwardOptions[]>>({
		performance: [],
		judged: [],
		volunteer_nominated: []
	});

	$effect(() => {
		let using = allAwardOptions;

		if (using.length === 0) {
			using = getOfficialAwardOptionsList(selectedProgram, possibleGrades);
		}

		untrack(() => {
			const j = using.filter((award) => award.selectedType === 'judged');
			excellenceAward = j.filter((award) => isExcellenceAward(award.name));
			designAward = j.filter((award) => isDesignAward(award.name));
			localState = {
				performance: using.filter((award) => award.selectedType === 'performance'),
				judged: j.filter((award) => !isExcellenceAward(award.name) && !isDesignAward(award.name)),
				volunteer_nominated: using.filter((award) => award.selectedType === 'volunteer_nominated')
			};
		});
	});

	let dropOut = $state<{ type: AwardType; awardOptions: AwardOptions[] } | null>(null);
	let dragIn = $state<{ type: AwardType; awardOptions: AwardOptions[] } | null>(null);

	function commit(type: AwardType, awardOptions: AwardOptions[]) {
		awardOptions.forEach((ao) => {
			ao.selectedType = type;
		});

		localState[type] = awardOptions;
	}

	function rollback(type: AwardType) {
		// force all columns to rollback their editing state
		// IMPORTANT: to avoid rendering warnings, we need to wait for the next tick
		tick().then(() => {
			localState[type] = [...localState[type]];
		});
	}

	function isAwardSelectionValid(type: AwardType, awardOptions: AwardOptions[]): boolean {
		return awardOptions.every((ao) => ao.possibleTypes.includes(type));
	}

	function handleAwardOptionsFinalize(type: AwardType, zone: string, e: DropEvent) {
		if (zone === 'others') {
			const originalState = localState[type];
			const proposedState = e.detail.items;
			if (originalState.length === proposedState.length) {
				if (isAwardSelectionValid(type, proposedState)) {
					commit(type, proposedState);
				} else {
					rollback(type);
				}
				return;
			} else if (originalState.length > proposedState.length) {
				dropOut = { type, awardOptions: proposedState };
			} else {
				dragIn = { type, awardOptions: proposedState };
			}

			if (dropOut && dragIn) {
				if (isAwardSelectionValid(dragIn.type, dragIn.awardOptions) && isAwardSelectionValid(dropOut.type, dropOut.awardOptions)) {
					commit(dragIn.type, dragIn.awardOptions);
					commit(dropOut.type, dropOut.awardOptions);
				} else {
					rollback(dragIn.type);
					rollback(dropOut.type);
				}
				dropOut = null;
				dragIn = null;
			}
		} else {
			if (isAwardSelectionValid(type, e.detail.items)) {
				commit(type, e.detail.items);
			} else {
				rollback(type);
			}
		}
	}

	async function openCustomAwardDialog() {
		const result = await dialogs.showCustom(CustomAwardDialog, {
			props: {
				existingAwards: [...allAwardOptions],
				selectedProgram,
				possibleGrades
			}
		});

		// If user didn't cancel, add the award to the appropriate list
		const customAward = result as AwardOptions | null;
		if (customAward) {
			if (customAward.selectedType === 'performance') {
				localState.performance.push(customAward);
			} else if (customAward.selectedType === 'judged') {
				localState.judged.push(customAward);
			} else {
				localState.volunteer_nominated.push(customAward);
			}
		}
	}

	function submit() {
		allAwardOptions = [
			...localState.performance,
			...excellenceAward,
			...designAward,
			...localState.judged,
			...localState.volunteer_nominated
		];
	}

	async function handleSave() {
		if (!onSave || saving) return;
		submit();
		saving = true;
		try {
			await onSave();
		} finally {
			saving = false;
		}
	}

	onDestroy(() => {
		if (!onSave) submit();
	});
</script>

<div class="space-y-6">
	<div class="flex items-center justify-between">
		<h2 class="text-xl font-semibold text-gray-900">{m.awards_setup()}</h2>
		<button onclick={openCustomAwardDialog} class="success tiny">{m.add_custom_award()}</button>
	</div>

	<div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
		<!-- Performance Awards -->
		<div class="space-y-3">
			<div>
				<h3 class="text-base font-semibold text-gray-800">{m.performance_awards()}</h3>
				<p class="mb-3 text-xs text-gray-600">
					{m.performance_awards_description()}
				</p>
			</div>
			<div class="space-y-2 border-t pt-3">
				<AwardSelectionColumn
					type="performance"
					zone="performance"
					awardOptions={localState.performance}
					onFinalize={handleAwardOptionsFinalize}
				/>
			</div>
		</div>

		<!-- Judged Awards -->
		<div class="space-y-3">
			<div>
				<h3 class="text-base font-semibold text-gray-800">{m.judged_awards()}</h3>
				<p class="mb-3 text-xs text-gray-600">
					{m.judged_awards_description()}
				</p>
			</div>
			<div class="space-y-2 border-t pt-3">
				{#if excellenceAward.length > 0}
					<ExcellenceAwardOptions bind:awards={excellenceAward} />
				{/if}
				{#if designAward.length > 0}
					<DesignAwardOptions bind:awards={designAward} />
				{/if}
				<AwardSelectionColumn type="judged" zone="others" awardOptions={localState.judged} onFinalize={handleAwardOptionsFinalize} />
			</div>
		</div>

		<!-- Nominated Awards -->
		<div class="space-y-3">
			<div>
				<h3 class="text-base font-semibold text-gray-800">{m.volunteer_nominated_awards()}</h3>
				<p class="mb-3 text-xs text-gray-600">
					{m.volunteer_nominated_awards_description()}
				</p>
			</div>
			<div class="space-y-2 border-t pt-3">
				<AwardSelectionColumn
					type="volunteer_nominated"
					zone="others"
					awardOptions={localState.volunteer_nominated}
					onFinalize={handleAwardOptionsFinalize}
				/>
			</div>
		</div>
	</div>

	<div class="border-t pt-6">
		<TeamGroupsStep bind:teams />
	</div>

	<div class="flex justify-between pt-4">
		<button
			onclick={() => {
				if (!onSave) submit();
				onPrev();
			}}
			class="secondary">{m.back()}</button
		>
		{#if onSave}
			<button type="button" onclick={() => void handleSave()} class="primary" disabled={saving}>
				{saving ? m.saving() : m.save_section()}
			</button>
		{:else}
			<button
				onclick={() => {
					submit();
					onNext();
				}}
				class="primary">{doneLabel ?? m.next_miscellaneous()}</button
			>
		{/if}
	</div>
</div>
