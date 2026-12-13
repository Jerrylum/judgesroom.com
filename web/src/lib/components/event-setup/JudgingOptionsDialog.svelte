<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { dialogs } from '#lib/index.svelte.ts';
	import Dialog from '#lib/components/dialog/Dialog.svelte';
	import { untrack } from 'svelte';
	import JudgingSettingsStep from './JudgingSettingsStep.svelte';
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
	<JudgingSettingsStep
		bind:judgingMethod={method}
		bind:notebookSubmissionMethod={notebooks}
		bind:notebookRubricScoreStep={notebookStep}
		bind:interviewRubricScoreStep={interviewStep}
		onNext={done}
		onPrev={cancel}
		onDone={done}
	/>
</Dialog>
