import { buildClientRouter } from './client-router-def';
import { app, subscriptions } from './index.svelte';
import { robotEventsCache } from './robotevents-cache.svelte';

export type { ClientRouter } from './client-router-def';

/**
 * Client router handlers — server can invoke these on this client.
 * Procedure shape lives in client-router-def.ts (shared with worker types).
 */
export const clientRouter = buildClientRouter({
	onEventSetupUpdate: (input) => {
		console.log(`📊 Event setup updated:`, input);
		app.handleEventSetupUpdate(input);
		const groupIds = new Set(input.essentialData.judgeGroups.map((group) => group.id));
		const judgeIds = new Set(input.judges.map((judge) => judge.id));
		for (const [key, cache] of Object.entries(subscriptions.allSubmissionCaches)) {
			if (!groupIds.has(cache.judgeGroupId) || !judgeIds.has(cache.judgeId)) {
				delete subscriptions.allSubmissionCaches[key];
			}
		}
		for (const groupId of Object.keys(subscriptions.allJudgeGroupsAwardRankings)) {
			if (!groupIds.has(groupId)) {
				delete subscriptions.allJudgeGroupsAwardRankings[groupId];
			}
		}
		for (const groupId of Object.keys(subscriptions.allJudgeGroupsReviewedTeams)) {
			if (!groupIds.has(groupId)) {
				delete subscriptions.allJudgeGroupsReviewedTeams[groupId];
			}
		}
	},

	onDeviceListUpdate: (input) => {
		console.log(`📊 Device list updated:`, input);
		app.handleDeviceListUpdate(input);
	},

	onClientAuthenticationChange: (input) => {
		console.log(`🔐 Client authentication changed:`, input);
		app.handleClientAuthenticationChange(input);
	},

	onAllTeamDataUpdate: (input) => {
		console.log(`📊 Team data updated:`, input);
		app.handleAllTeamDataUpdate(input);
	},

	onTeamDataUpdate: (input) => {
		console.log(`📊 Team data updated:`, input);
		app.handleTeamDataUpdate(input);
	},

	onAllJudgesUpdate: (input) => {
		console.log(`📊 Judges updated:`, input);
		app.handleAllJudgesUpdate(input);
	},

	onAwardRankingsUpdate: (input) => {
		console.log(`📊 Award rankings partial updated:`, input);

		const awardRankings = subscriptions.allJudgeGroupsAwardRankings[input.judgeGroupId];

		if (input.judgeGroupId !== awardRankings?.judgeGroupId) {
			throw new Error('CRITICAL: Award rankings update for wrong judge group');
		}

		const index = awardRankings.judgedAwards.indexOf(input.awardName);
		if (index === -1) {
			throw new Error('CRITICAL: Award not found');
		}

		if (!awardRankings.rankings[input.teamId]) {
			awardRankings.rankings[input.teamId] = [];
		}

		awardRankings.rankings[input.teamId][index] = input.ranking;
	},

	onReviewedTeamsUpdate: (input) => {
		console.log(`📊 Reviewed teams updated:`, input);

		const reviewedTeams = subscriptions.allJudgeGroupsReviewedTeams[input.judgeGroupId];

		if (!reviewedTeams) {
			throw new Error('CRITICAL: This judge group is not subscribed to');
		}

		reviewedTeams.push(input.teamId);
	},

	onReassignTeams: (input) => {
		console.log(`📊 Team assignments updated:`, input);
		app.handleReassignTeamsUpdate(input);
	},

	onSubmissionCacheUpdate: (input) => {
		console.log(`📊 Submission cache updated:`, input);
		for (const cache of input) {
			const uuid = cache.tiId || cache.enrId || cache.tnId || 'null';
			subscriptions.allSubmissionCaches[uuid] = cache;
		}
	},

	onFinalAwardNominationsUpdate: (input) => {
		console.log(`📊 Final award nominations updated:`, input);
		app.handleFinalAwardNominationsUpdate(input.awardName, input.nominations);
	},

	onAwardNoWinnerUpdate: (input) => {
		console.log(`📊 Award no-winner updated:`, input);
		app.handleAwardNoWinnerUpdate(input.awardName, input.noWinner);
	},

	onAwardDeliberationStarted: () => {
		console.log(`🏆 Award deliberation started - opening award nomination tab`);

		const essData = app.getEssentialData();
		if (!essData) {
			throw new Error('CRITICAL: Essential data not found');
		}

		app.handleEssentialDataUpdate({ ...essData, judgingStep: 'award_deliberations' });
	},

	onJudgingStepUpdate: (judgingStep) => {
		const essData = app.getEssentialData();
		if (!essData) {
			throw new Error('CRITICAL: Essential data not found');
		}

		app.handleEssentialDataUpdate({ ...essData, judgingStep });
	},

	onTeamPhotoUpdate: (input) => {
		console.log(`📷 Team photo updated:`, input);
		if (input.action === 'added') {
			subscriptions.allTeamPhotos[input.photo.id] = input.photo;
		} else {
			delete subscriptions.allTeamPhotos[input.photoId];
		}
	},

	onRobotEventsCache: (input) => {
		robotEventsCache.applyUpdate(input);
	}
});
