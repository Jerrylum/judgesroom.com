<script lang="ts">
	import { Axis, ScatterChart, Tooltip } from 'layerchart';
	import { scaleUtc } from 'd3-scale';
	import { activityChart, type ActivityMinute } from '#lib/activity.ts';
	import { formatTimestamp } from '#lib/room-fields.ts';
	import { formatCount, formatUtcTick } from '#lib/ui/format.ts';

	let { minutes }: { minutes: ActivityMinute[] } = $props();

	const now = Date.now();
	const day = 24 * 60 * 60 * 1000;

	const sampled = $derived(
		activityChart(minutes, now)
			.low.flat()
			.map((minute) => ({ ...minute, date: new Date(minute.minute) }))
	);

	const creditMax = $derived(axisMax(sampled.map((row) => row.credits)));
	const countMax = $derived(axisMax(sampled.flatMap((row) => [row.rowsRead, row.rowsWritten, row.requests, row.websocketMessages])));

	const rows = $derived(
		sampled.map((row) => ({
			...row,
			rowsReadPlot: plotCount(row.rowsRead, countMax, creditMax),
			rowsWrittenPlot: plotCount(row.rowsWritten, countMax, creditMax),
			requestsPlot: plotCount(row.requests, countMax, creditMax),
			websocketMessagesPlot: plotCount(row.websocketMessages, countMax, creditMax)
		}))
	);

	const series = [
		{ key: 'credits', label: 'Credit used', value: 'credits', color: '#0f172a' },
		{ key: 'rowsRead', label: 'Rows read', value: 'rowsReadPlot', color: '#2563eb' },
		{ key: 'rowsWritten', label: 'Rows written', value: 'rowsWrittenPlot', color: '#16a34a' },
		{ key: 'requests', label: 'Requests', value: 'requestsPlot', color: '#c2410c' },
		{ key: 'websocketMessages', label: 'WebSocket messages', value: 'websocketMessagesPlot', color: '#7c3aed' }
	];

	function plotCount(value: number, sourceMax: number, targetMax: number): number {
		return (value / sourceMax) * targetMax;
	}

	function axisMax(values: number[]): number {
		const max = Math.max(0, ...values);
		if (max <= 0) {
			return 1;
		}
		const padded = max * 1.1;
		const magnitude = 10 ** Math.floor(Math.log10(padded));
		return Math.ceil(padded / magnitude) * magnitude;
	}
</script>

{#if rows.length === 0}
	<p class="text-sm text-slate-600">No activity recorded in the last 24 hours.</p>
{:else}
	<div class="h-72 w-full">
		<ScatterChart
			data={rows}
			x="date"
			xScale={scaleUtc()}
			xDomain={[new Date(now - day), new Date(now)]}
			yDomain={[0, creditMax]}
			yBaseline={0}
			legend
			highlight={{ lines: false, points: true }}
			{series}
			padding={{ left: 56, bottom: 28, top: 16, right: 52 }}
			props={{ points: { r: 3.5 } }}
			axis={chartAxis}
			tooltip={chartTooltip}
		/>
	</div>
{/if}

{#snippet chartAxis()}
	<Axis placement="left" label="Credit used" format={formatCount} />
	<Axis placement="right" domain={[0, countMax]} label="Count" format={formatCount} />
	<Axis placement="bottom" format={formatUtcTick} />
{/snippet}

{#snippet chartTooltip({ context }: { context: { tooltip: { data: (typeof rows)[number] | null } } })}
	{#if context.tooltip.data}
		{@const row = context.tooltip.data}
		<Tooltip.Root>
			<Tooltip.Header>{formatTimestamp(row.minute)}</Tooltip.Header>
			<Tooltip.List>
				<Tooltip.Item label="Credit used" value={formatCount(row.credits)} />
				<Tooltip.Item label="Rows read" value={formatCount(row.rowsRead)} />
				<Tooltip.Item label="Rows written" value={formatCount(row.rowsWritten)} />
				<Tooltip.Item label="Requests" value={formatCount(row.requests)} />
				<Tooltip.Item label="WebSocket messages" value={formatCount(row.websocketMessages)} />
			</Tooltip.List>
		</Tooltip.Root>
	{/if}
{/snippet}
