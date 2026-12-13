<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { dialogs } from '#lib/index.svelte.ts';

	interface Props {
		accessControlEnabled: boolean;
		isJudgesRoomJoined: boolean;
		disabled?: boolean;
	}

	let { accessControlEnabled = $bindable(false), isJudgesRoomJoined, disabled = false }: Props = $props();

	async function handleAccessControlChange(input: HTMLInputElement) {
		const checked = input.checked;

		if (checked) {
			const confirmed = await dialogs.showConfirmation({
				title: m.enable_access_control_confirm_title(),
				message: isJudgesRoomJoined ? m.enable_access_control_confirm_message() : m.enable_access_control_confirm_message_new_room(),
				confirmText: m.enable_access_control_confirm_title(),
				cancelText: m.cancel(),
				confirmButtonClass: 'danger'
			});
			if (!confirmed) {
				input.checked = accessControlEnabled;
				return;
			}
		} else if (isJudgesRoomJoined) {
			const confirmed = await dialogs.showConfirmation({
				title: m.disable_access_control_confirm_title(),
				message: m.disable_access_control_confirm_message(),
				confirmText: m.disable_access_control_confirm_title(),
				cancelText: m.cancel(),
				confirmButtonClass: 'danger'
			});
			if (!confirmed) {
				input.checked = accessControlEnabled;
				return;
			}
		}

		accessControlEnabled = checked;
	}
</script>

<label class="flex cursor-pointer items-start space-x-3">
	<input
		type="checkbox"
		checked={accessControlEnabled}
		onchange={(event) => {
			void handleAccessControlChange(event.currentTarget as HTMLInputElement);
		}}
		class="mt-1"
		{disabled}
	/>
	<div class="flex-1">
		<div class="font-medium text-gray-900">{m.enable_access_control()}</div>
		<p class="mt-1 text-sm text-gray-600">{m.enable_access_control_description()}</p>
	</div>
</label>
