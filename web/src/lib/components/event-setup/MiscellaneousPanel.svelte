<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import AccessControlField from './AccessControlField.svelte';

	interface Props {
		accessControlEnabled: boolean;
		onSave: () => Promise<boolean>;
		saveDisabled: boolean;
	}

	let { accessControlEnabled = $bindable(false), onSave, saveDisabled }: Props = $props();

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
	<div>
		<h2 class="text-xl font-semibold text-gray-900">{m.settings_room_access()}</h2>
		<p class="mt-1 text-sm text-gray-600">{m.room_access_description()}</p>
	</div>
	<AccessControlField bind:accessControlEnabled isJudgesRoomJoined disabled={saving} />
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
