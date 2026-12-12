<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { rubricScoreStepOptions } from '@judgesroom.com/protocol/src/event';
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

	const notebookScoreStepOptions = $derived(rubricScoreStepOptions(notebookRubricScoreStep));
	const interviewScoreStepOptions = $derived(rubricScoreStepOptions(interviewRubricScoreStep));
</script>

<div class="space-y-6">
	<h2 class="text-xl font-semibold text-gray-900">{m.judging_settings()}</h2>

	<div class="space-y-3">
		<label class="flex cursor-pointer items-stretch space-x-3">
			<input type="radio" name="judgingMethod" value="walk_in" class="mt-0.5" bind:group={judgingMethod} />
			<div>
				<div class="font-medium">{m.walk_in_judging()}</div>
				<div class="text-sm text-gray-600">{m.walk_in_judging_description()}</div>
			</div>
		</label>

		<label class="flex cursor-pointer items-stretch space-x-3">
			<input type="radio" name="judgingMethod" value="assigned" class="mt-0.5" bind:group={judgingMethod} />
			<div>
				<div class="font-medium">{m.pre_assigned_judging()}</div>
				<div class="text-sm text-gray-600">{m.pre_assigned_judging_description()}</div>
			</div>
		</label>
	</div>

	<fieldset class="max-w-lg">
		<legend class="font-medium text-gray-900">{m.notebook_submission_method()}</legend>
		<p class="mt-1 text-sm text-gray-600">{m.notebook_submission_method_description()}</p>
		<div class="mt-3 flex flex-col gap-2">
			<label class="flex items-center gap-2">
				<input type="radio" name="notebookSubmissionMethod" value="digital" bind:group={notebookSubmissionMethod} />
				<span class="text-sm text-gray-700">{m.notebook_submission_method_digital()}</span>
			</label>
			<label class="flex items-center gap-2">
				<input type="radio" name="notebookSubmissionMethod" value="physical" bind:group={notebookSubmissionMethod} />
				<span class="text-sm text-gray-700">{m.notebook_submission_method_physical()}</span>
			</label>
		</div>
	</fieldset>

	<label class="block max-w-sm">
		<div class="font-medium text-gray-900">{m.notebook_rubric_score_step()}</div>
		<p class="mt-1 text-sm text-gray-600">{m.notebook_rubric_score_step_description()}</p>
		<select
			class="classic mt-2"
			value={notebookRubricScoreStep}
			onchange={(event) => {
				notebookRubricScoreStep = Number(event.currentTarget.value);
			}}
		>
			{#each notebookScoreStepOptions as step (step)}
				<option value={step}>{step}</option>
			{/each}
		</select>
	</label>

	<label class="block max-w-sm">
		<div class="font-medium text-gray-900">{m.interview_rubric_score_step()}</div>
		<p class="mt-1 text-sm text-gray-600">{m.interview_rubric_score_step_description()}</p>
		<select
			class="classic mt-2"
			value={interviewRubricScoreStep}
			onchange={(event) => {
				interviewRubricScoreStep = Number(event.currentTarget.value);
			}}
		>
			{#each interviewScoreStepOptions as step (step)}
				<option value={step}>{step}</option>
			{/each}
		</select>
	</label>

	<div class="flex justify-between pt-4">
		<button type="button" onclick={onPrev} class="secondary">{m.back()}</button>
		<button type="button" onclick={onNext} class="primary">{m.next_awards_setup()}</button>
	</div>
</div>
