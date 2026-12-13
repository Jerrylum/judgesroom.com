<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import JudgingSettings from './JudgingSettings.svelte';
	import type { JudgingMethod } from '@judgesroom.com/protocol/src/judging';
	import type { NotebookSubmissionMethod } from '@judgesroom.com/protocol/src/team';

	interface Props {
		judgingMethod: JudgingMethod;
		notebookSubmissionMethod: NotebookSubmissionMethod;
		notebookRubricScoreStep: number;
		interviewRubricScoreStep: number;
		onNext: () => void;
		onPrev: () => void;
	}

	let {
		judgingMethod = $bindable(),
		notebookSubmissionMethod = $bindable(),
		notebookRubricScoreStep = $bindable(),
		interviewRubricScoreStep = $bindable(),
		onNext,
		onPrev
	}: Props = $props();
</script>

<div class="space-y-6">
	<h2 class="text-xl font-semibold text-gray-900">{m.judging_settings()}</h2>
	<JudgingSettings bind:judgingMethod bind:notebookSubmissionMethod bind:notebookRubricScoreStep bind:interviewRubricScoreStep />
	<div class="flex justify-between pt-4">
		<button type="button" onclick={onPrev} class="secondary">{m.back()}</button>
		<button type="button" onclick={onNext} class="primary">{m.next_awards_setup()}</button>
	</div>
</div>
