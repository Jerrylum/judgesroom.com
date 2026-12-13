<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { dialogs } from '#lib/index.svelte.ts';
	import Dialog from '#lib/components/dialog/Dialog.svelte';
	import { untrack } from 'svelte';
	import JudgingSettings from './JudgingSettings.svelte';
	import type { JudgingMethod } from '@judgesroom.com/protocol/src/judging';
	import type { NotebookSubmissionMethod } from '@judgesroom.com/protocol/src/team';

	interface Props {
		judgingMethod: JudgingMethod;
		notebookSubmissionMethod: NotebookSubmissionMethod;
		notebookRubricScoreStep: number;
		interviewRubricScoreStep: number;
	}

	let { judgingMethod, notebookSubmissionMethod, notebookRubricScoreStep, interviewRubricScoreStep }: Props = $props();

	let method = $state(untrack(() => judgingMethod));
	let notebooks = $state(untrack(() => notebookSubmissionMethod));
	let notebookStep = $state(untrack(() => notebookRubricScoreStep));
	let interviewStep = $state(untrack(() => interviewRubricScoreStep));

	function done() {
		dialogs.closeDialog({
			judgingMethod: method,
			notebookSubmissionMethod: notebooks,
			notebookRubricScoreStep: notebookStep,
			interviewRubricScoreStep: interviewStep
		});
	}

	function cancel() {
		dialogs.closeDialog(null);
	}
</script>

<Dialog open={true} onClose={cancel} innerContainerClass="max-w-xl">
	<h3 id="dialog-title" class="mb-4 text-lg font-semibold text-gray-900">{m.judging_settings()}</h3>
	<JudgingSettings
		bind:judgingMethod={method}
		bind:notebookSubmissionMethod={notebooks}
		bind:notebookRubricScoreStep={notebookStep}
		bind:interviewRubricScoreStep={interviewStep}
	/>
	<div class="mt-6 flex justify-end gap-2">
		<button type="button" onclick={cancel} class="secondary">{m.cancel()}</button>
		<button type="button" onclick={done} class="primary">{m.done()}</button>
	</div>
</Dialog>
