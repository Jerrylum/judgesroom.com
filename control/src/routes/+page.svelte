<script lang="ts">
	import { formatRoomId, formatTimestamp, vexEventsUrl } from '#lib/room-fields.ts';
	import Disclosure from '#lib/ui/Disclosure.svelte';
	import Paginator from '#lib/ui/Paginator.svelte';
	import RoomMenu from '#lib/ui/RoomMenu.svelte';
	import StatusPill from '#lib/ui/StatusPill.svelte';
	import { formatCount, pageCount, pageSlice, roomStatus } from '#lib/ui/format.ts';

	let { data, form } = $props();

	const backfill = $derived(form?.backfill);
	const rooms = $derived(data.rooms ?? []);
	const policy = $derived(form?.policy ?? data.policy);
	const policyError = $derived(form?.policyError ?? data.policyError);
	const usage = $derived(data.usage ?? null);

	let query = $state('');
	let statusFilter = $state<'All' | 'Open' | 'Suspended' | 'Deleting'>('All');
	let roomPage = $state(1);

	const visibleRooms = $derived(
		rooms.filter((room) => {
			const status = roomStatus(room);
			if (statusFilter !== 'All' && status !== statusFilter) {
				return false;
			}
			const haystack = `${room.eventName} ${room.sku ?? ''} ${formatRoomId(room.roomId)}`.toLowerCase();
			return haystack.includes(query.trim().toLowerCase());
		})
	);
	const roomPageCount = $derived(pageCount(visibleRooms.length));
	const currentRoomPage = $derived(Math.min(roomPage, roomPageCount));
	const pagedRooms = $derived(pageSlice(visibleRooms, currentRoomPage));

	const cards = $derived(
		usage
			? [
					{ label: 'Credits', value: formatCount(usage.credits), detail: 'Total storage credits used.' },
					{
						label: 'Active rooms',
						value: formatCount(usage.rooms),
						detail: 'Rooms with activity in the last 24 hours, including deleted rooms.'
					},
					{ label: 'Rooms created', value: formatCount(usage.creates), detail: 'New rooms created in the last 24 hours.' },
					{
						label: 'Repeated limit hits',
						value: formatCount(usage.repeatedExhaustion),
						detail: 'Rooms that ran out of credits more than once.'
					},
					{ label: 'Credit refusals', value: formatCount(usage.refusals), detail: 'Requests blocked because the room was out of credits.' },
					{ label: 'Uploaded bytes', value: formatCount(usage.uploadBytes), detail: 'Total size of interview photos uploaded.' }
				]
			: []
	);
</script>

<main class="mx-auto max-w-5xl space-y-6 px-6 py-8">
	<section class="rounded-lg border border-slate-200 bg-white p-5">
		<h1 class="text-xl font-semibold text-slate-950">Last 24 hours</h1>
		{#if usage}
			<div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{#each cards as card (card.label)}
					<div class="rounded-md bg-slate-50 px-3 py-3">
						<p class="text-xs text-slate-500">{card.label}</p>
						<p class="mt-1 text-lg font-semibold text-slate-950">{card.value}</p>
						<p class="mt-1 text-xs text-slate-600">{card.detail}</p>
					</div>
				{/each}
			</div>
		{:else}
			<p class="mt-3 text-sm text-slate-700">Usage history is unavailable.</p>
		{/if}
	</section>

	<section class="rounded-lg border border-slate-200 bg-white p-5">
		<div class="flex flex-wrap items-end justify-between gap-3">
			<h2 class="text-xl font-semibold text-slate-950">Rooms</h2>
			<input
				class="classic w-64 max-w-full"
				type="search"
				placeholder="Event, SKU, or room"
				bind:value={query}
				oninput={() => (roomPage = 1)}
				aria-label="Filter rooms"
			/>
		</div>
		<div class="mt-3 flex flex-wrap gap-2">
			{#each ['All', 'Open', 'Suspended', 'Deleting'] as label (label)}
				<button
					class={statusFilter === label ? 'primary' : 'cancel'}
					type="button"
					onclick={() => {
						statusFilter = label as typeof statusFilter;
						roomPage = 1;
					}}
				>
					{label}
				</button>
			{/each}
		</div>
		{#if form?.roomActionError}
			<p class="mt-4 text-sm text-slate-700">{form.roomActionError}</p>
		{/if}
		{#if rooms.length === 0}
			<p class="mt-6 text-sm text-slate-800">No rooms yet. Rooms created before this release are not listed until a backfill reads them.</p>
		{:else if visibleRooms.length === 0}
			<p class="mt-6 text-sm text-slate-700">No rooms match this filter.</p>
		{:else}
			<div class="mt-4 overflow-x-auto">
				<table class="w-full text-left text-sm">
					<thead class="text-xs text-slate-500">
						<tr>
							<th class="px-3 py-2 font-medium">Event</th>
							<th class="px-3 py-2 font-medium">SKU</th>
							<th class="px-3 py-2 font-medium">Judges</th>
							<th class="px-3 py-2 font-medium">Teams</th>
							<th class="px-3 py-2 font-medium">Status</th>
							<th class="px-3 py-2 font-medium">Created</th>
							<th class="px-3 py-2 text-right font-medium">Actions</th>
						</tr>
					</thead>
					<tbody>
						{#each pagedRooms as room (room.durableObjectId)}
							{@const skuUrl = vexEventsUrl(room.sku)}
							<tr class="hover:bg-slate-50">
								<td class="px-3 py-3">
									<a class="font-medium text-slate-950 underline" href="/rooms/{room.durableObjectId}">{room.eventName}</a>
								</td>
								<td class="px-3 py-3 font-mono text-xs">
									{#if skuUrl}
										<a class="underline" href={skuUrl} target="_blank" rel="noopener noreferrer">{room.sku}</a>
									{/if}
								</td>
								<td class="px-3 py-3">{room.judgeCount}</td>
								<td class="px-3 py-3">{room.teamCount}</td>
								<td class="px-3 py-3"><StatusPill status={roomStatus(room)} /></td>
								<td class="px-3 py-3 whitespace-nowrap">{formatTimestamp(room.createdAt)}</td>
								<td class="px-3 py-3 text-right">
									<RoomMenu {room} />
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<Paginator page={currentRoomPage} pageCount={roomPageCount} onpage={(page) => (roomPage = page)} />
		{/if}
	</section>

	<Disclosure title="Maintenance">
		<form method="POST" action="?/backfill">
			<button class="lightweight" type="submit">Backfill</button>
		</form>
		{#if backfill}
			<p class="mt-3 text-sm text-slate-700">
				{#if !backfill.configured}
					Backfill is not configured on this Worker.
				{:else if backfill.error}
					{backfill.error}
				{:else}
					Read {backfill.read} room{backfill.read === 1 ? '' : 's'}.
					{backfill.done ? 'No further pages.' : 'Another page remains.'}
				{/if}
			</p>
		{/if}

		{#if policy}
			<form method="POST" action="?/policy" class="mt-6 max-w-xl">
				<h3 class="text-sm font-medium text-slate-950">Switches</h3>
				<p class="mt-1 text-sm text-slate-600">These stop new rooms and new photo uploads. Judging in an existing room continues.</p>
				<label class="mt-3 flex items-center gap-2 text-sm text-slate-900">
					<input type="checkbox" name="roomCreation" checked={policy.roomCreation} />
					Allow room creation
				</label>
				<label class="mt-2 flex items-center gap-2 text-sm text-slate-900">
					<input type="checkbox" name="photoUploads" checked={policy.photoUploads} />
					Allow photo uploads
				</label>
				<label class="mt-3 block text-sm text-slate-900">
					Reason
					<input class="classic mt-1 w-full" name="reason" type="text" required />
				</label>
				<button class="primary mt-3" type="submit">Save switches</button>
				{#if policyError}
					<p class="mt-2 text-sm text-slate-700">{policyError}</p>
				{/if}
			</form>
		{:else if policyError}
			<p class="mt-6 text-sm text-slate-700">{policyError}</p>
		{/if}
	</Disclosure>
</main>
