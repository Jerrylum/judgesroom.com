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
		onSave?: () => Promise<boolean>;
		onDone?: () => void;
	}

	let {
		judgingMethod = $bindable(),
		notebookSubmissionMethod = $bindable(),
		notebookRubricScoreStep = $bindable(),
		interviewRubricScoreStep = $bindable(),
		onNext,
		onPrev,
		onSave,
		onDone
	}: Props = $props();

	let saving = $state(false);

	async function handleSave() {
		if (!onSave || saving) return;
		saving = true;
		try {
			await onSave();
		} finally {
			saving = false;
		}
	}

	const notebookScoreStepOptions = $derived(rubricScoreStepOptions(notebookRubricScoreStep));
	const interviewScoreStepOptions = $derived(rubricScoreStepOptions(interviewRubricScoreStep));
</script>

<div class="space-y-6">
	<h2 class="text-xl font-semibold text-gray-900">{m.judging_settings()}</h2>

	<div class="space-y-3">
		<div class="font-medium text-gray-900">{m.judging_method()}</div>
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

	<div class="max-w-lg space-y-3">
		<div class="font-medium text-gray-900">{m.notebook_submission_method()}</div>
		<label class="flex cursor-pointer items-stretch space-x-3">
			<input type="radio" name="notebookSubmissionMethod" value="digital" class="mt-0.5" bind:group={notebookSubmissionMethod} />
			<div>
				<div class="font-medium">{m.notebook_submission_method_digital()}</div>
				<div class="text-sm text-gray-600">{m.notebook_submission_method_digital_description()}</div>
			</div>
		</label>
		<label class="flex cursor-pointer items-stretch space-x-3">
			<input type="radio" name="notebookSubmissionMethod" value="physical" class="mt-0.5" bind:group={notebookSubmissionMethod} />
			<div>
				<div class="font-medium">{m.notebook_submission_method_physical()}</div>
				<div class="text-sm text-gray-600">{m.notebook_submission_method_physical_description()}</div>
			</div>
		</label>
	</div>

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
		{#if onDone}
			<div></div>
			<button type="button" onclick={onDone} class="primary">{m.done()}</button>
		{:else}
			<button type="button" onclick={onPrev} class="secondary">{m.back()}</button>
			{#if onSave}
				<button type="button" onclick={() => void handleSave()} class="primary" disabled={saving}>
					{saving ? m.saving() : m.save_section()}
				</button>
			{:else}
				<button type="button" onclick={onNext} class="primary">{m.next_awards_setup()}</button>
			{/if}
		{/if}
	</div>
</div>
