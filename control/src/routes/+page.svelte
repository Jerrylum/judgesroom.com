<script lang="ts">
	import { formatRoomId, formatTimestamp, vexEventsUrl } from '#lib/room-fields.ts';

	let { data, form } = $props();

	const backfill = $derived(form?.backfill);
	const rooms = $derived(data.rooms ?? []);
	const policy = $derived(form?.policy ?? data.policy);
	const policyError = $derived(form?.policyError ?? data.policyError);
	const usage = $derived(data.usage ?? null);
</script>

<main class="mx-auto max-w-5xl px-6 py-10">
	<h1 class="text-2xl font-semibold text-neutral-950">Rooms</h1>
	<p class="mt-2 text-sm text-neutral-600">Public room fields. Refresh a room after its event or roster changes.</p>
	<form method="POST" action="?/backfill" class="mt-6">
		<button class="rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900" type="submit">Backfill</button>
	</form>
	{#if backfill}
		<p class="mt-3 text-sm text-neutral-700">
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
		<form method="POST" action="?/policy" class="mt-8 max-w-xl">
			<h2 class="text-sm font-medium text-neutral-950">Switches</h2>
			<p class="mt-1 text-sm text-neutral-600">These stop new rooms and new photo uploads. Judging in an existing room continues.</p>
			<label class="mt-3 flex items-center gap-2 text-sm text-neutral-900">
				<input type="checkbox" name="roomCreation" checked={policy.roomCreation} />
				Allow room creation
			</label>
			<label class="mt-2 flex items-center gap-2 text-sm text-neutral-900">
				<input type="checkbox" name="photoUploads" checked={policy.photoUploads} />
				Allow photo uploads
			</label>
			<label class="mt-3 block text-sm text-neutral-900">
				Reason
				<input class="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5" name="reason" required />
			</label>
			<button class="mt-3 rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900" type="submit">Save switches</button>
			{#if policyError}
				<p class="mt-2 text-sm text-neutral-700">{policyError}</p>
			{/if}
		</form>
	{:else if policyError}
		<p class="mt-8 text-sm text-neutral-700">{policyError}</p>
	{/if}

	<section class="mt-8">
		<h2 class="text-sm font-medium text-neutral-950">Last 24 hours</h2>
		{#if usage}
			<dl class="mt-3 grid max-w-md grid-cols-[12rem_1fr] gap-y-2 text-sm">
				<dt class="text-neutral-600">Credits</dt>
				<dd>{usage.credits}</dd>
				<dt class="text-neutral-600">Rooms</dt>
				<dd>{usage.rooms}</dd>
				<dt class="text-neutral-600">Creates</dt>
				<dd>{usage.creates}</dd>
				<dt class="text-neutral-600">Rooms empty more than once</dt>
				<dd>{usage.repeatedExhaustion}</dd>
				<dt class="text-neutral-600">Credit refusals</dt>
				<dd>{usage.refusals}</dd>
				<dt class="text-neutral-600">Uploaded bytes</dt>
				<dd>{usage.uploadBytes}</dd>
			</dl>
			<p class="mt-3 text-sm text-neutral-600">
				Samples from the last 24 hours. Quiet minutes are blank. Deletion does not erase them immediately.
			</p>
		{:else}
			<p class="mt-3 text-sm text-neutral-700">Usage history is unavailable.</p>
		{/if}
	</section>

	{#if rooms.length === 0}
		<p class="mt-8 text-neutral-800">No rooms yet. Rooms created before this release are not listed until a backfill reads them.</p>
	{:else}
		<table class="mt-8 w-full border-collapse text-left text-sm">
			<thead class="border-b border-neutral-300 text-neutral-600">
				<tr>
					<th class="py-2 pr-4 font-medium">Event</th>
					<th class="py-2 pr-4 font-medium">SKU</th>
					<th class="py-2 pr-4 font-medium">Room</th>
					<th class="py-2 pr-4 font-medium">Judges</th>
					<th class="py-2 pr-4 font-medium">Teams</th>
					<th class="py-2 pr-4 font-medium">Status</th>
					<th class="py-2 font-medium">Created</th>
				</tr>
			</thead>
			<tbody>
				{#each rooms as room (room.durableObjectId)}
					{@const skuUrl = vexEventsUrl(room.sku)}
					<tr class="border-b border-neutral-200">
						<td class="py-3 pr-4">
							<a class="underline" href="/rooms/{room.durableObjectId}">{room.eventName}</a>
						</td>
						<td class="py-3 pr-4 font-mono text-xs">
							{#if skuUrl}
								<a class="underline" href={skuUrl} target="_blank" rel="noopener noreferrer">{room.sku}</a>
							{/if}
						</td>
						<td class="py-3 pr-4 font-mono text-xs">{formatRoomId(room.roomId)}</td>
						<td class="py-3 pr-4">{room.judgeCount}</td>
						<td class="py-3 pr-4">{room.teamCount}</td>
						<td class="py-3 pr-4">{room.deleting ? 'Deleting' : room.suspended ? 'Suspended' : 'Open'}</td>
						<td class="py-3">{formatTimestamp(room.createdAt)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</main>
