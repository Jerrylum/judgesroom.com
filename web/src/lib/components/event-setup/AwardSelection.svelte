<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import CustomAwardDialog from './CustomAwardDialog.svelte';
	import { dialogs } from '#lib/index.svelte.ts';
	import { getOfficialAwardOptionsList, type AwardOptions } from '#lib/award.svelte.ts';
	import { isExcellenceAward, isDesignAward, type AwardType, type Program } from '@judgesroom.com/protocol/src/award';
	import type { EventGradeLevel } from '@judgesroom.com/protocol/src/event';
	import type { JudgeGuideVersion } from '@judgesroom.com/protocol/src/judge-guide';
	import { getEventGradeLevelOptions } from '#lib/event.svelte.ts';
	import ExcellenceAwardOptions from './ExcellenceAwardOptions.svelte';
	import DesignAwardOptions from './DesignAwardOptions.svelte';
	import AwardSelectionColumn from './AwardSelectionColumn.svelte';
	import { onDestroy, tick, untrack } from 'svelte';

	interface Props {
		selectedProgram: Program;
		selectedEventGradeLevel: EventGradeLevel;
		judgeGuideVersion: JudgeGuideVersion;
		allAwardOptions: AwardOptions[];
		registerSubmit?: (submit: () => void) => void;
		flushOnDestroy?: boolean;
	}

	type DropEvent = CustomEvent<{ items: AwardOptions[] }>;

	let {
		selectedProgram,
		selectedEventGradeLevel,
		judgeGuideVersion,
		allAwardOptions = $bindable(),
		registerSubmit,
		flushOnDestroy = false
	}: Props = $props();

	const gradeOptions = $derived(getEventGradeLevelOptions(selectedProgram));
	const possibleGrades = $derived(gradeOptions.find((grade) => grade.value === selectedEventGradeLevel)?.grades ?? []);

	function currentAwardOptions(): AwardOptions[] {
		if (allAwardOptions.length > 0) return allAwardOptions;
		return getOfficialAwardOptionsList(selectedProgram, possibleGrades, judgeGuideVersion);
	}

	function splitAwardOptions(using: AwardOptions[]) {
		const judged = using.filter((award) => award.selectedType === 'judged');
		return {
			excellenceAward: judged.filter((award) => isExcellenceAward(award.name)),
			designAward: judged.filter((award) => isDesignAward(award.name)),
			localState: {
				performance: using.filter((award) => award.selectedType === 'performance'),
				judged: judged.filter((award) => !isExcellenceAward(award.name) && !isDesignAward(award.name)),
				volunteer_nominated: using.filter((award) => award.selectedType === 'volunteer_nominated')
			} satisfies Record<AwardType, AwardOptions[]>
		};
	}

	const splitAwards = $derived(splitAwardOptions(currentAwardOptions()));
	let excellenceAward = $derived(splitAwards.excellenceAward);
	let designAward = $derived(splitAwards.designAward);
	let localState = $derived(splitAwards.localState);

	let dropOut = $state<{ type: AwardType; awardOptions: AwardOptions[] } | null>(null);
	let dragIn = $state<{ type: AwardType; awardOptions: AwardOptions[] } | null>(null);

	function commit(type: AwardType, awardOptions: AwardOptions[]) {
		awardOptions.forEach((award) => {
			award.selectedType = type;
		});

		localState[type] = awardOptions;
	}

	function rollback(type: AwardType) {
		tick().then(() => {
			localState[type] = [...localState[type]];
		});
	}

	function isAwardSelectionValid(type: AwardType, awardOptions: AwardOptions[]): boolean {
		return awardOptions.every((award) => award.possibleTypes.includes(type));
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

	untrack(() => registerSubmit?.(submit));

	function handleAwardOptionsFinalize(type: AwardType, zone: string, event: DropEvent) {
		if (zone === 'others') {
			const originalState = localState[type];
			const proposedState = event.detail.items;
			if (originalState.length === proposedState.length) {
				if (isAwardSelectionValid(type, proposedState)) {
					commit(type, proposedState);
					submit();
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
					submit();
				} else {
					rollback(dragIn.type);
					rollback(dropOut.type);
				}
				dropOut = null;
				dragIn = null;
			}
		} else if (isAwardSelectionValid(type, event.detail.items)) {
			commit(type, event.detail.items);
			submit();
		} else {
			rollback(type);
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

		const customAward = result as AwardOptions | null;
		if (!customAward) return;
		if (customAward.selectedType === 'performance') {
			localState.performance.push(customAward);
		} else if (customAward.selectedType === 'judged') {
			localState.judged.push(customAward);
		} else {
			localState.volunteer_nominated.push(customAward);
		}
		submit();
	}

	onDestroy(() => {
		if (flushOnDestroy) submit();
	});
</script>

<div class="space-y-6">
	<div class="flex items-center justify-between">
		<h2 class="text-xl font-semibold text-gray-900">{m.awards_setup()}</h2>
		<button type="button" onclick={openCustomAwardDialog} class="secondary shrink-0">{m.add_custom_award()}</button>
	</div>

	<div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
		<div class="space-y-3">
			<div>
				<h3 class="text-base font-semibold text-gray-800">{m.performance_awards()}</h3>
				<p class="mb-3 text-xs text-gray-600">{m.performance_awards_description()}</p>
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

		<div class="space-y-3">
			<div>
				<h3 class="text-base font-semibold text-gray-800">{m.judged_awards()}</h3>
				<p class="mb-3 text-xs text-gray-600">{m.judged_awards_description()}</p>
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

		<div class="space-y-3">
			<div>
				<h3 class="text-base font-semibold text-gray-800">{m.volunteer_nominated_awards()}</h3>
				<p class="mb-3 text-xs text-gray-600">{m.volunteer_nominated_awards_description()}</p>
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
</div>
