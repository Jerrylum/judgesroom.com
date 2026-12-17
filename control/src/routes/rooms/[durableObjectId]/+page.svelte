<script lang="ts">
	import { formatRoomId, formatTimestamp, vexEventsUrl } from '#lib/room-fields.ts';

	let { data, form } = $props();

	const room = $derived(form?.room !== undefined ? form.room : data.room);
	const roomPolicy = $derived(form?.roomPolicy ?? null);
	const suspended = $derived(roomPolicy ? roomPolicy.suspended : Boolean(room?.suspended));
</script>

<main class="mx-auto max-w-3xl px-6 py-10">
	<p class="text-sm"><a class="underline" href="/">Rooms</a></p>
	{#if room}
		{@const skuUrl = vexEventsUrl(room.sku)}
		<h1 class="mt-4 text-2xl font-semibold text-neutral-950">{room.eventName}</h1>
		<dl class="mt-8 grid grid-cols-[8rem_1fr] gap-y-3 text-sm">
			<dt class="text-neutral-600">Room</dt>
			<dd class="font-mono text-xs">{formatRoomId(room.roomId)}</dd>
			<dt class="text-neutral-600">Program</dt>
			<dd>{room.program}</dd>
			<dt class="text-neutral-600">SKU</dt>
			<dd class="font-mono text-xs">
				{#if skuUrl}
					<a class="underline" href={skuUrl} target="_blank" rel="noopener noreferrer">{room.sku}</a>
				{/if}
			</dd>
			<dt class="text-neutral-600">Division</dt>
			<dd>{room.divisionId ?? ''}</dd>
			<dt class="text-neutral-600">Judges</dt>
			<dd>{room.judgeCount}</dd>
			<dt class="text-neutral-600">Teams</dt>
			<dd>{room.teamCount}</dd>
			<dt class="text-neutral-600">Status</dt>
			<dd>{suspended ? 'Suspended' : 'Open'}</dd>
			<dt class="text-neutral-600">Created</dt>
			<dd>{formatTimestamp(room.createdAt)}</dd>
			<dt class="text-neutral-600">Updated</dt>
			<dd>{formatTimestamp(room.updatedAt)}</dd>
			<dt class="text-neutral-600">Synced</dt>
			<dd>{formatTimestamp(room.syncedAt)}</dd>
			{#if roomPolicy}
				<dt class="text-neutral-600">Balance</dt>
				<dd>{roomPolicy.balance}</dd>
				<dt class="text-neutral-600">Cap</dt>
				<dd>{roomPolicy.cap}</dd>
				<dt class="text-neutral-600">Refill</dt>
				<dd>{roomPolicy.refill}</dd>
			{/if}
		</dl>
		{#if form?.error}
			<p class="mt-6 text-sm text-neutral-700">{form.error}</p>
		{/if}
		<form method="POST" action="?/refresh" class="mt-8">
			<button class="rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900" type="submit">Refresh</button>
		</form>
		<form method="POST" action="?/suspend" class="mt-6">
			<label class="block text-sm text-neutral-900">
				Reason
				<input class="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5" name="reason" required />
			</label>
			<button class="mt-3 rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900" type="submit">Suspend</button>
		</form>
		<form method="POST" action="?/resume" class="mt-6">
			<label class="block text-sm text-neutral-900">
				Reason
				<input class="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5" name="reason" required />
			</label>
			<button class="mt-3 rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900" type="submit">Resume</button>
		</form>
		<form method="POST" action="?/budget" class="mt-6">
			<label class="block text-sm text-neutral-900">
				Cap
				<input class="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5" name="cap" type="number" min="1" step="1" required />
			</label>
			<label class="mt-3 block text-sm text-neutral-900">
				Refill
				<input class="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5" name="refill" type="number" min="1" step="1" required />
			</label>
			<label class="mt-3 block text-sm text-neutral-900">
				Reason
				<input class="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5" name="reason" required />
			</label>
			<button class="mt-3 rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900" type="submit">Set credits</button>
		</form>
		<form method="POST" action="?/reset" class="mt-6">
			<label class="block text-sm text-neutral-900">
				Reason
				<input class="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5" name="reason" required />
			</label>
			<button class="mt-3 rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900" type="submit">Reset credits</button>
		</form>
	{:else}
		<p class="mt-8 text-neutral-800">This room is not in the directory.</p>
	{/if}
</main>
