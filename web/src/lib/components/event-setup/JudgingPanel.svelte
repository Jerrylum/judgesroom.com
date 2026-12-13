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
		onSave: () => Promise<boolean>;
		saveDisabled: boolean;
	}

	let {
		judgingMethod = $bindable(),
		notebookSubmissionMethod = $bindable(),
		notebookRubricScoreStep = $bindable(),
		interviewRubricScoreStep = $bindable(),
		onSave,
		saveDisabled
	}: Props = $props();

	let saving = $state(false);

	async function handleSave() {
		if (saving || saveDisabled) return;
		saving = true;
		try {
			await onSave();
		} finally {
			saving = false;
		}
	}
</script>

<div class="space-y-6">
	<h2 class="text-xl font-semibold text-gray-900">{m.judging_settings()}</h2>
	<JudgingSettings bind:judgingMethod bind:notebookSubmissionMethod bind:notebookRubricScoreStep bind:interviewRubricScoreStep />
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
