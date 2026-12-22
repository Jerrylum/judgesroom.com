<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import AwardSelection from './AwardSelection.svelte';
	import { type AwardOptions } from '#lib/award.svelte.ts';
	import type { Program } from '@judgesroom.com/protocol/src/award';
	import type { EventGradeLevel } from '@judgesroom.com/protocol/src/event';
	import type { JudgeGuideVersion } from '@judgesroom.com/protocol/src/judge-guide';
	import { gtag } from '#lib/index.svelte.ts';

	gtag('event', 'award_selection_step_loaded');

	interface Props {
		selectedProgram: Program;
		selectedEventGradeLevel: EventGradeLevel;
		judgeGuideVersion: JudgeGuideVersion;
		allAwardOptions: AwardOptions[];
		onNext: () => void;
		onPrev: () => void;
		doneLabel?: string;
	}

	let { selectedProgram, selectedEventGradeLevel, judgeGuideVersion, allAwardOptions = $bindable(), onNext, onPrev, doneLabel }: Props =
		$props();

	let submit = () => {};
</script>

<div class="space-y-6">
	<AwardSelection
		{selectedProgram}
		{selectedEventGradeLevel}
		{judgeGuideVersion}
		bind:allAwardOptions
		registerSubmit={(fn) => (submit = fn)}
		flushOnDestroy
	/>

	<div class="flex justify-between pt-4">
		<button
			type="button"
			onclick={() => {
				submit();
				onPrev();
			}}
			class="secondary">{m.back()}</button
		>
		<button
			type="button"
			onclick={() => {
				submit();
				onNext();
			}}
			class="primary">{doneLabel ?? m.next_miscellaneous()}</button
		>
	</div>
</div>
