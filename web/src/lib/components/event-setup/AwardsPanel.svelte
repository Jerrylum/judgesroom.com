<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import AwardSelection from './AwardSelection.svelte';
	import { type AwardOptions } from '#lib/award.svelte.ts';
	import type { Program } from '@judgesroom.com/protocol/src/award';
	import type { EventGradeLevel } from '@judgesroom.com/protocol/src/event';

	interface Props {
		selectedProgram: Program;
		selectedEventGradeLevel: EventGradeLevel;
		allAwardOptions: AwardOptions[];
		onSave: () => Promise<boolean>;
		saveDisabled: boolean;
	}

	let { selectedProgram, selectedEventGradeLevel, allAwardOptions = $bindable(), onSave, saveDisabled }: Props = $props();

	let submit = () => {};
	let saving = $state(false);

	async function handleSave() {
		if (saving || saveDisabled) return;
		submit();
		saving = true;
		try {
			await onSave();
		} finally {
			saving = false;
		}
	}
</script>

<div class="space-y-6">
	<AwardSelection {selectedProgram} {selectedEventGradeLevel} bind:allAwardOptions registerSubmit={(fn) => (submit = fn)} />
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
