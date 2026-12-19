<script lang="ts">
	import type { RoomDirectoryListItem } from '@judgesroom.com/worker/src/directory/list-item';
	import { dialogs } from '#lib/dialog.svelte.ts';
	import { formatRoomId } from '#lib/room-fields.ts';
	import CreditLimitsDialog from '#lib/ui/CreditLimitsDialog.svelte';
	import DestroyRoomDialog from '#lib/ui/DestroyRoomDialog.svelte';
	import RowOverflowMenu from '#lib/ui/RowOverflowMenu.svelte';
	import { roomStatus } from '#lib/ui/format.ts';

	let {
		room,
		cap
	}: {
		room: RoomDirectoryListItem;
		cap?: number;
	} = $props();

	let copied = $state(false);
	const status = $derived(roomStatus(room));

	function post(action: string, fields: Record<string, string>) {
		const form = document.createElement('form');
		form.method = 'POST';
		form.action = `?/${action}`;
		for (const [name, value] of Object.entries({
			durableObjectId: room.durableObjectId,
			syncedAt: String(room.syncedAt),
			...fields
		})) {
			const input = document.createElement('input');
			input.type = 'hidden';
			input.name = name;
			input.value = value;
			form.append(input);
		}
		document.body.append(form);
		form.submit();
	}

	async function copyRoomId() {
		const id = formatRoomId(room.roomId);
		if (!id) {
			await dialogs.showAlert({ title: 'Room ID', message: 'This room has no room ID yet.' });
			return;
		}
		try {
			await navigator.clipboard.writeText(id);
			copied = true;
			setTimeout(() => (copied = false), 1500);
		} catch {
			await dialogs.showAlert({ title: 'Room ID', message: id });
		}
	}

	async function changeSuspension(action: 'suspend' | 'resume') {
		const reason = await dialogs.showPrompt({
			title: `${action === 'suspend' ? 'Suspend' : 'Resume'} ${room.eventName}`,
			message:
				action === 'suspend'
					? 'This pauses judging in this room and records your reason in the audit log.'
					: 'This reopens judging in this room and records your reason in the audit log.',
			defaultValue: action === 'suspend' ? 'Suspended from the Control Room' : 'Resumed from the Control Room',
			confirmText: action === 'suspend' ? 'Suspend' : 'Resume'
		});
		if (!reason?.trim()) return;
		post(action, { reason });
	}

	async function editCredits() {
		const result = (await dialogs.showCustom(CreditLimitsDialog, {
			props: { eventName: room.eventName, ...(cap !== undefined ? { cap } : {}) }
		})) as { action: 'budget'; cap: number; reason: string } | { action: 'reset'; reason: string } | null;
		if (!result) return;
		if (result.action === 'budget') {
			post('budget', { cap: String(result.cap), reason: result.reason });
			return;
		}
		post('reset', { reason: result.reason });
	}

	async function destroyRoom() {
		const result = (await dialogs.showCustom(DestroyRoomDialog, {
			props: { eventName: room.eventName, suspended: room.suspended, deleting: room.deleting }
		})) as { reason: string; eventName: string } | null;
		if (!result) return;
		post('destroy', { reason: result.reason, eventName: result.eventName });
	}
</script>

<RowOverflowMenu align="right" label="Actions for {room.eventName}">
	{#snippet children({ close })}
		<button
			type="button"
			role="menuitem"
			class="block text-gray-800"
			onclick={() => {
				close();
				void copyRoomId();
			}}
		>
			{copied ? 'Copied' : 'Copy room ID'}
		</button>
		{#if status === 'Deleting'}
			<button
				type="button"
				role="menuitem"
				class="block text-red-600"
				onclick={() => {
					close();
					void destroyRoom();
				}}
			>
				Try again
			</button>
		{:else}
			<button
				type="button"
				role="menuitem"
				class="block text-gray-800"
				onclick={() => {
					close();
					void changeSuspension(status === 'Suspended' ? 'resume' : 'suspend');
				}}
			>
				{status === 'Suspended' ? 'Resume' : 'Suspend'}
			</button>
			<button
				type="button"
				role="menuitem"
				class="block text-gray-800"
				onclick={() => {
					close();
					void editCredits();
				}}
			>
				Credit limits
			</button>
			<button
				type="button"
				role="menuitem"
				class="block text-red-600"
				onclick={() => {
					close();
					void destroyRoom();
				}}
			>
				Destroy
			</button>
		{/if}
	{/snippet}
</RowOverflowMenu>
