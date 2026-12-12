<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { app, subscriptions } from '#lib/index.svelte.ts';
	import TeamRow from './TeamRow.svelte';

	interface Props {
		searchQuery: string;
	}

	let { searchQuery }: Props = $props();

	const judgingMethod = $derived(app.getEssentialData()?.judgingMethod);
	const teamsById = $derived(app.getAllTeamInfoAndData());
	const submissionCaches = $derived(Object.values(subscriptions.allSubmissionCaches));
	const normalizedQuery = $derived(searchQuery.trim().toLowerCase());

	const teams = $derived.by(() => {
		if (judgingMethod !== 'assigned') return [];
		const assignedIds = new Set(app.getAllJudgeGroups().flatMap((group) => group.assignedTeams));
		return Object.values(teamsById)
			.filter((team) => !assignedIds.has(team.id))
			.sort((left, right) => left.number.localeCompare(right.number, undefined, { numeric: true }))
			.map((team) => {
				const caches = submissionCaches.filter((cache) => cache.teamId === team.id);
				return {
					teamId: team.id,
					teamNumber: team.number,
					teamName: team.name,
					notebookDone: caches.some((cache) => Boolean(cache.enrId)),
					interviewDone: caches.some((cache) => Boolean(cache.tiId)),
					notebookDevelopmentStatus: team.notebookDevelopmentStatus,
					absent: team.absent
				};
			});
	});

	const visibleTeams = $derived(
		teams.filter(
			(team) =>
				!normalizedQuery || team.teamNumber.toLowerCase().includes(normalizedQuery) || team.teamName.toLowerCase().includes(normalizedQuery)
		)
	);
</script>

{#if visibleTeams.length > 0}
	<section class="space-y-3 rounded-lg bg-white p-6 shadow-sm">
		<div>
			<h3 class="text-lg font-medium text-gray-900">{m.unassigned_teams_section()}</h3>
			<p class="mt-1 text-sm text-gray-600">{m.unassigned_teams_section_description()}</p>
		</div>
		<div class="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
			{#each visibleTeams as team (team.teamId)}
				<TeamRow
					teamId={team.teamId}
					teamNumber={team.teamNumber}
					teamName={team.teamName}
					notebookDone={team.notebookDone}
					interviewDone={team.interviewDone}
					notebookDevelopmentStatus={team.notebookDevelopmentStatus}
					absent={team.absent}
					canReassign={false}
					canAssign={true}
				/>
			{/each}
		</div>
	</section>
{/if}
