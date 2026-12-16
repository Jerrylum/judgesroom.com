<script lang="ts">
	let { data } = $props();

	function createdAt(value: number): string {
		return new Date(value).toISOString().replace('T', ' ').slice(0, 16);
	}
</script>

<main class="mx-auto max-w-5xl px-6 py-10">
	<h1 class="text-2xl font-semibold text-neutral-950">Rooms</h1>
	<p class="mt-2 text-sm text-neutral-600">Rooms created since this release.</p>
	{#if data.rooms.length === 0}
		<p class="mt-8 text-neutral-800">No rooms yet. Rooms created before this release are not listed yet.</p>
	{:else}
		<table class="mt-8 w-full border-collapse text-left text-sm">
			<thead class="border-b border-neutral-300 text-neutral-600">
				<tr>
					<th class="py-2 pr-4 font-medium">Event</th>
					<th class="py-2 pr-4 font-medium">Room</th>
					<th class="py-2 pr-4 font-medium">Judges</th>
					<th class="py-2 pr-4 font-medium">Teams</th>
					<th class="py-2 font-medium">Created</th>
				</tr>
			</thead>
			<tbody>
				{#each data.rooms as room (room.durableObjectId)}
					<tr class="border-b border-neutral-200">
						<td class="py-3 pr-4">{room.eventName}</td>
						<td class="py-3 pr-4 font-mono text-xs">{room.roomId}</td>
						<td class="py-3 pr-4">{room.judgeCount}</td>
						<td class="py-3 pr-4">{room.teamCount}</td>
						<td class="py-3">{createdAt(room.createdAt)} UTC</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</main>
