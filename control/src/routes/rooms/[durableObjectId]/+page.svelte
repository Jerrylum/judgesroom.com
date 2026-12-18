<script lang="ts">
	import { activityChart, type ActivityChartPoint } from '#lib/activity.ts';
	import { formatRoomId, formatTimestamp, vexEventsUrl } from '#lib/room-fields.ts';

	let { data, form } = $props();

	const room = $derived(form?.room !== undefined ? form.room : data.room);
	const roomPolicy = $derived(form?.roomPolicy ?? null);
	const suspended = $derived(roomPolicy ? roomPolicy.suspended : Boolean(room?.suspended));
	const deleting = $derived(Boolean(room?.deleting));
	const pendingDestruction = $derived(form?.pendingDestruction === true);
	const status = $derived(deleting ? 'Deleting' : suspended ? 'Suspended' : 'Open');
	const activity = $derived(data.activity ?? null);
	const chart = $derived(activity ? activityChart(activity.minutes, Date.now()) : null);

	function line(segment: ActivityChartPoint[]): string {
		return segment.map((point) => `${point.x},${point.y}`).join(' ');
	}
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
			<dd>{status}</dd>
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
				<dt class="text-neutral-600">Refill per 10 seconds</dt>
				<dd>{roomPolicy.refill}</dd>
			{/if}
		</dl>
		{#if form?.error}
			<p class="mt-6 text-sm text-neutral-700">{form.error}</p>
		{/if}
		<section class="mt-8">
			<h2 class="text-sm font-medium text-neutral-950">Last 24 hours</h2>
			{#if activity && chart}
				<dl class="mt-3 grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
					<dt class="text-neutral-600">Credits</dt>
					<dd>{activity.credits}</dd>
					<dt class="text-neutral-600">Refusals</dt>
					<dd>{activity.refusals}</dd>
					<dt class="text-neutral-600">Rows read</dt>
					<dd>{activity.rowsRead}</dd>
					<dt class="text-neutral-600">Rows written</dt>
					<dd>{activity.rowsWritten}</dd>
				</dl>
				<svg class="mt-4 w-full" viewBox="0 0 {chart.width} {chart.height}" role="img" aria-label="Credit balance, last 24 hours">
					<line x1="0" y1={chart.zeroY} x2={chart.width} y2={chart.zeroY} class="stroke-neutral-200" stroke-width="1" />
					{#each chart.cap as segment, index (index)}
						<polyline points={line(segment)} fill="none" class="stroke-neutral-300" stroke-width="1" />
					{/each}
					{#each chart.low as segment, index (index)}
						<polyline points={line(segment)} fill="none" class="stroke-neutral-950" stroke-width="1.5" />
						{#each segment as point, pointIndex (`${index}-${pointIndex}`)}
							<circle cx={point.x} cy={point.y} r="1.5" class="fill-neutral-950" />
						{/each}
					{/each}
					{#each chart.last as segment, index (index)}
						<polyline points={line(segment)} fill="none" class="stroke-neutral-500" stroke-width="1.5" />
					{/each}
				</svg>
				<p class="mt-3 text-sm text-neutral-600">
					Samples from the last 24 hours. Quiet minutes are blank. Deletion does not erase them immediately.
				</p>
			{:else}
				<p class="mt-3 text-sm text-neutral-700">Usage history is unavailable.</p>
			{/if}
		</section>
		<form method="POST" action="?/refresh" class="mt-8">
			<button class="rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900" type="submit">Refresh</button>
		</form>
		{#if pendingDestruction}
			<p class="mt-6 text-sm text-neutral-700">Deletion has started.</p>
			<a class="mt-3 inline-block text-sm text-neutral-900 underline" href="/rooms/{room.durableObjectId}">Check status</a>
		{:else if deleting}
			<form method="POST" action="?/destroy" class="mt-6">
				<p class="text-sm text-neutral-700">Deletion has not finished. Try again to remove what remains.</p>
				<label class="mt-3 block text-sm text-neutral-900">
					Reason
					<input class="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5" name="reason" required />
				</label>
				<button class="mt-3 rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900" type="submit">Try again</button>
			</form>
		{:else if suspended}
			<form method="POST" action="?/destroy" class="mt-6">
				<p class="text-sm text-neutral-700">This permanently deletes the room. Type the event name to confirm.</p>
				<label class="mt-3 block text-sm text-neutral-900">
					Event name
					<input class="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5" name="eventName" required />
				</label>
				<label class="mt-3 block text-sm text-neutral-900">
					Reason
					<input class="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5" name="reason" required />
				</label>
				<input type="hidden" name="syncedAt" value={room.syncedAt} />
				<button class="mt-3 rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900" type="submit">Destroy</button>
			</form>
		{/if}
		{#if !deleting && !pendingDestruction}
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
				Refill per 10 seconds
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
			<button class="mt-3 rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900" type="submit">Restore default credit limits</button>
		</form>
		{/if}
	{:else}
		<p class="mt-8 text-neutral-800">This room is not in the directory.</p>
	{/if}
</main>
