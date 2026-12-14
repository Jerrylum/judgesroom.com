<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { JudgesPanelSelection } from '#lib/judges-tab-search.ts';

	interface GroupNavItem {
		id: string;
		name: string;
		judgeCount: number;
		teamCount: number;
	}

	interface Props {
		selected: JudgesPanelSelection | null;
		onSelect: (selection: JudgesPanelSelection) => void;
		showUnassigned: boolean;
		unassignedCount: number;
		groups: GroupNavItem[];
		searchActive?: boolean;
		unassignedSearchMatches?: number;
		groupSearchMatches?: Record<string, number>;
	}

	let {
		selected,
		onSelect,
		showUnassigned,
		unassignedCount,
		groups,
		searchActive = false,
		unassignedSearchMatches = 0,
		groupSearchMatches = {}
	}: Props = $props();

	function isSelected(selection: JudgesPanelSelection): boolean {
		if (!selected) return false;
		if (selection.kind === 'unassigned') return selected.kind === 'unassigned';
		return selected.kind === 'group' && selection.groupId === selected.groupId;
	}

	function navButtonClass(active: boolean, matchCount: number) {
		const hasSearchMatches = searchActive && matchCount > 0;
		return [
			'flex w-full shrink-0 min-w-0 items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm font-medium',
			active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100',
			searchActive && !active && matchCount === 0 ? 'opacity-50' : '',
			hasSearchMatches && !active ? 'ring-2 ring-slate-400 ring-inset' : ''
		]
			.filter(Boolean)
			.join(' ');
	}
</script>

<nav class="flex flex-col gap-2" aria-label={m.judge_groups()}>
	{#if showUnassigned}
		<button
			type="button"
			class={navButtonClass(isSelected({ kind: 'unassigned' }), unassignedSearchMatches)}
			aria-current={isSelected({ kind: 'unassigned' }) ? 'page' : undefined}
			onclick={() => onSelect({ kind: 'unassigned' })}
		>
			<span class="min-w-0 flex-1 truncate text-left">{m.teams_rubrics_unassigned_group()}</span>
			<span class="flex shrink-0 items-center gap-1 self-center">
				{#if searchActive && unassignedSearchMatches > 0}
					<span
						class={[
							'rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
							isSelected({ kind: 'unassigned' }) ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-800'
						].join(' ')}
					>
						{unassignedSearchMatches}
					</span>
				{/if}
				<span
					class={[
						'rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
						isSelected({ kind: 'unassigned' }) ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-900'
					].join(' ')}
				>
					{unassignedCount}
				</span>
			</span>
		</button>
	{/if}
	{#each groups as group (group.id)}
		{@const groupMatches = groupSearchMatches[group.id] ?? 0}
		<button
			type="button"
			class={navButtonClass(isSelected({ kind: 'group', groupId: group.id }), groupMatches)}
			aria-current={isSelected({ kind: 'group', groupId: group.id }) ? 'page' : undefined}
			onclick={() => onSelect({ kind: 'group', groupId: group.id })}
		>
			<span class="min-w-0 flex-1 text-left">
				<span class="block truncate">{group.name}</span>
				<span
					class={[
						'mt-0.5 block truncate text-xs font-normal',
						isSelected({ kind: 'group', groupId: group.id }) ? 'text-white/80' : 'text-slate-500'
					].join(' ')}
				>
					{m.judges_nav_group_summary({
						judgeCount: String(group.judgeCount),
						teamCount: String(group.teamCount)
					})}
				</span>
			</span>
			{#if searchActive && groupMatches > 0}
				<span
					class={[
						'shrink-0 self-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
						isSelected({ kind: 'group', groupId: group.id }) ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-800'
					].join(' ')}
				>
					{groupMatches}
				</span>
			{/if}
		</button>
	{/each}
</nav>