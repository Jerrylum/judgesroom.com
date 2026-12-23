<script lang="ts">
	import { onMount } from 'svelte';
	import { formatRoomId, formatTimestamp, vexEventsUrl } from '#lib/room-fields.ts';
	import RoomMenu from '#lib/ui/RoomMenu.svelte';
	import StatusPill from '#lib/ui/StatusPill.svelte';
	import { formatCount, roomStatus } from '#lib/ui/format.ts';

	let { data, form } = $props();

	const room = $derived(form?.room !== undefined ? form.room : data.room);
	const roomPolicy = $derived(form?.roomPolicy ?? null);
	const suspended = $derived(roomPolicy ? roomPolicy.suspended : Boolean(room?.suspended));
	const deleting = $derived(Boolean(room?.deleting));
	const pendingDestruction = $derived(form?.pendingDestruction === true);
	const status = $derived(roomStatus({ deleting, suspended }));
	const activity = $derived(data.activity ?? null);
	const menuRoom = $derived(room ? { ...room, suspended, deleting } : null);

	let chartReady = $state(false);

	onMount(() => {
		chartReady = true;
	});
</script>

<main class="mx-auto max-w-5xl px-6 py-8">
	<p class="text-sm"><a class="underline" href="/">Rooms</a></p>
	<div class="mt-4 flex items-start justify-between gap-3">
		<div class="flex flex-wrap items-center gap-3">
			<h1 class="text-2xl font-semibold text-slate-950">{room ? room.eventName : 'Room'}</h1>
			{#if room}
				<StatusPill {status} />
			{/if}
		</div>
		{#if menuRoom && !pendingDestruction}
			<RoomMenu room={menuRoom} cap={roomPolicy?.cap} />
		{/if}
	</div>

	{#if pendingDestruction && room}
		<p class="mt-6 text-sm text-slate-700">Deletion has started.</p>
		<a class="mt-3 inline-block text-sm text-slate-900 underline" href="/rooms/{room.durableObjectId}">Check status</a>
	{:else if room}
		{@const skuUrl = vexEventsUrl(room.sku)}
		<dl class="mt-6 grid max-w-xl grid-cols-[8rem_1fr] gap-y-3 text-sm">
			<dt class="text-slate-500">Room</dt>
			<dd class="font-mono text-xs">{formatRoomId(room.roomId)}</dd>
			<dt class="text-slate-500">Program</dt>
			<dd>{room.program}</dd>
			<dt class="text-slate-500">SKU</dt>
			<dd class="font-mono text-xs">
				{#if skuUrl}
					<a class="underline" href={skuUrl} target="_blank" rel="noopener noreferrer">{room.sku}</a>
				{/if}
			</dd>
			<dt class="text-slate-500">Division</dt>
			<dd>{room.divisionId ?? ''}</dd>
			<dt class="text-slate-500">Judges</dt>
			<dd>{room.judgeCount}</dd>
			<dt class="text-slate-500">Teams</dt>
			<dd>{room.teamCount}</dd>
			<dt class="text-slate-500">Status</dt>
			<dd>{status}</dd>
			<dt class="text-slate-500">Created</dt>
			<dd>{formatTimestamp(room.createdAt)}</dd>
			<dt class="text-slate-500">Updated</dt>
			<dd>{formatTimestamp(room.updatedAt)}</dd>
			<dt class="text-slate-500">Synced</dt>
			<dd>{formatTimestamp(room.syncedAt)}</dd>
			{#if roomPolicy}
				<dt class="text-slate-500">Balance</dt>
				<dd>{formatCount(roomPolicy.balance)}</dd>
				<dt class="text-slate-500">Cap</dt>
				<dd>{formatCount(roomPolicy.cap)}</dd>
				<dt class="text-slate-500">Refill per 10 seconds</dt>
				<dd>{formatCount(roomPolicy.refill)}</dd>
			{/if}
		</dl>
		{#if form?.error}
			<p class="mt-6 text-sm text-slate-700">{form.error}</p>
		{/if}
		<form method="POST" action="?/refresh" class="mt-6">
			<button class="primary" type="submit">Refresh</button>
		</form>
		<p class="mt-2 text-xs text-slate-500">Fetch the latest room status, counts, and credit balance.</p>
	{:else}
		<p class="mt-6 text-sm text-slate-800">This room is no longer in the directory.</p>
	{/if}

	<section class="mt-8">
		{#if activity}
			<dl class="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
				<div class="rounded-md bg-white px-3 py-3 ring-1 ring-slate-200">
					<p class="text-xs text-slate-500">Credit used</p>
					<p class="mt-1 text-lg font-semibold">{formatCount(activity.credits)}</p>
				</div>
				<div class="rounded-md bg-white px-3 py-3 ring-1 ring-slate-200">
					<p class="text-xs text-slate-500">Requests</p>
					<p class="mt-1 text-lg font-semibold">{formatCount(activity.requests)}</p>
				</div>
				<div class="rounded-md bg-white px-3 py-3 ring-1 ring-slate-200">
					<p class="text-xs text-slate-500">WebSocket messages</p>
					<p class="mt-1 text-lg font-semibold">{formatCount(activity.websocketMessages)}</p>
				</div>
				<div class="rounded-md bg-white px-3 py-3 ring-1 ring-slate-200">
					<p class="text-xs text-slate-500">Rows read</p>
					<p class="mt-1 text-lg font-semibold">{formatCount(activity.rowsRead)}</p>
				</div>
				<div class="rounded-md bg-white px-3 py-3 ring-1 ring-slate-200">
					<p class="text-xs text-slate-500">Rows written</p>
					<p class="mt-1 text-lg font-semibold">{formatCount(activity.rowsWritten)}</p>
				</div>
			</dl>
			<div class="mt-4 rounded-lg border border-slate-200 bg-white p-4">
				{#if chartReady}
					{#await import('#lib/ui/BalanceChart.svelte') then chart}
						<chart.default minutes={activity.minutes} />
					{/await}
				{/if}
				<dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
					<div>
						<dt class="font-medium text-slate-950">Credit used</dt>
						<dd class="text-slate-600">
							Credits charged during that minute, including rows, requests, and WebSocket messages. The left axis is credit used.
						</dd>
					</div>
					<div>
						<dt class="font-medium text-slate-950">Requests</dt>
						<dd class="text-slate-600">
							Room API requests, media requests, and WebSocket upgrades during that minute. The right axis is the count.
						</dd>
					</div>
					<div>
						<dt class="font-medium text-slate-950">WebSocket messages</dt>
						<dd class="text-slate-600">Incoming WebSocket messages during that minute. The right axis is the count.</dd>
					</div>
					<div>
						<dt class="font-medium text-slate-950">Rows read</dt>
						<dd class="text-slate-600">Rows read during that minute. The right axis is the count.</dd>
					</div>
					<div>
						<dt class="font-medium text-slate-950">Rows written</dt>
						<dd class="text-slate-600">Rows written during that minute. The right axis is the count.</dd>
					</div>
				</dl>
				<p class="mt-3 text-sm text-slate-600">
					Activity from the last 24 hours. Quiet minutes are blank. Recent history remains available for a time after a room is deleted.
					Hover a minute for details. Click a legend entry to focus that series. Times are UTC.
				</p>
			</div>
		{:else}
			<p class="text-sm text-slate-700">Usage history is unavailable.</p>
		{/if}
	</section>
</main>
