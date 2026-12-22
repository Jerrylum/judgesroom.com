<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { app, subscriptions, tabs, dialogs } from '#lib/index.svelte.ts';
	import {
		isJudgeGuideVersionOlderThanLatest,
		LATEST_JUDGE_GUIDE_VERSION,
		resolveJudgeGuideVersion
	} from '@judgesroom.com/protocol/src/judge-guide';
	import {
		dismissJudgeGuideNotice,
		judgeGuideNoticeEpoch,
		wasJudgeGuideNoticeDismissed
	} from '#lib/judge-guide-notice.ts';
	import Header from './Header.svelte';
	import TabBar from './TabBar.svelte';
	import type { AwardRankingsFullUpdate, SubmissionCache } from '@judgesroom.com/protocol/src/rubric';
	import type { TeamPhoto } from '@judgesroom.com/protocol/src/media';
	import { JudgesTab, type Tab } from '#lib/tab.svelte.ts';
	import { errorToString } from '#lib/utils.svelte.ts';

	// Get tab state
	const allTabs = $derived(tabs.allTabs);
	const activeTabId = $derived(tabs.activeTab);
	const activeTab = $derived(activeTabId ? tabs.getTab(activeTabId) : null);
	const isJudgingReady = $derived(app.isJudgingReady());
	const sessionEpoch = $derived(app.getSessionEpoch());
	const currentJudgeGroupId = $derived(app.getCurrentUserJudgeGroup()?.id ?? null);
	const isJudgeAdvisor = $derived(app.getCurrentUser()?.role === 'judge_advisor');
	const isViewingAwardNominationTab = $derived(activeTab?.type === 'award_nomination');
	const isViewingOverviewTab = $derived(activeTab?.type === 'overview');
	const isViewingJudgesTab = $derived(activeTab?.type === 'judges');
	const overviewTabSubscriptionScope = $derived(tabs.overviewTab.subscriptionScope);
	let subscriptionScope = $state<'all_judge_groups' | 'current_judge_group'>('current_judge_group');
	let targetJudgeGroupIds = $state<string[]>([]);

	$effect(() => {
		if (isJudgeAdvisor) {
			tabs.ensureTab(new JudgesTab(), 'overview');
		} else {
			tabs.removeTabOfType('judges');
		}
	});

	const judgingMethod = $derived(app.getEssentialData()?.judgingMethod);

	$effect(() => {
		if (judgingMethod === 'walk_in') {
			subscriptionScope = 'all_judge_groups';
		} else if (isViewingOverviewTab) {
			subscriptionScope = overviewTabSubscriptionScope;
		} else if (isViewingAwardNominationTab || isViewingJudgesTab) {
			subscriptionScope = 'all_judge_groups';
		} else {
			subscriptionScope = 'current_judge_group';
		}
	});

	$effect(() => {
		if (!currentJudgeGroupId || subscriptionScope === 'all_judge_groups') {
			targetJudgeGroupIds = app.getAllJudgeGroups().map((group) => group.id);
		} else {
			targetJudgeGroupIds = [currentJudgeGroupId];
		}
	});

	// Tab handlers
	function switchTab(tabId: string) {
		tabs.switchToTab(tabId);
	}

	async function closeTab(tabId: string) {
		const tab = tabs.getTab(tabId);

		// Check if tab has unsaved data
		if (tab && tab.isDataUnsaved()) {
			const confirmed = await dialogs.showConfirmation({
				title: m.unsaved_changes(),
				message: m.you_have_unsaved_changes(),
				confirmText: m.close_anyway(),
				cancelText: m.keep_editing(),
				confirmButtonClass: 'danger',
				cancelButtonClass: 'primary'
			});

			if (!confirmed) {
				return; // User cancelled, don't close the tab
			}
		}

		tabs.closeTab(tabId);
	}

	function reorderTabs(newOrder: Tab[]) {
		tabs.reorderTabs(newOrder);
	}

	// Warn user before closing browser tab if there are unsaved changes
	$effect(() => {
		const handleBeforeUnload = (e: BeforeUnloadEvent) => {
			const hasUnsavedData = allTabs.some((tab) => tab.isDataUnsaved());
			if (hasUnsavedData) {
				// Modern browsers require both preventDefault and returnValue
				e.preventDefault();
				e.returnValue = ''; // Chrome requires returnValue to be set
				return ''; // Some browsers use the return value
			}
		};

		window.addEventListener('beforeunload', handleBeforeUnload);

		return () => {
			window.removeEventListener('beforeunload', handleBeforeUnload);
		};
	});

	$effect(() => {
		if (!isJudgingReady) return;
		sessionEpoch;

		console.log('Subscribing to award rankings', $state.snapshot(targetJudgeGroupIds));
		app.wrpcClient.judging.subscribeAwardRankings
			.mutation({ judgeGroupIds: targetJudgeGroupIds, exclusive: true })
			.then((data) => {
				subscriptions.allJudgeGroupsAwardRankings = data.reduce(
					(acc, curr) => {
						acc[curr.judgeGroupId] = curr;
						return acc;
					},
					{} as Record<string, AwardRankingsFullUpdate>
				);
			})
			.catch((error) => {
				console.error('Failed to subscribe to award rankings:', error);
				app.addErrorNotice(errorToString(error));
			});

		return () => {
			console.log('Unsubscribing from award rankings');
			app.wrpcClient.judging.unsubscribeAwardRankings.notify();
		};
	});

	$effect(() => {
		if (!isJudgingReady) return;
		sessionEpoch;

		console.log('Subscribing to reviewed teams', $state.snapshot(targetJudgeGroupIds));

		app.wrpcClient.judging.subscribeReviewedTeams
			.mutation({ judgeGroupIds: targetJudgeGroupIds, exclusive: true })
			.then((data) => {
				subscriptions.allJudgeGroupsReviewedTeams = data.reduce(
					(acc, curr) => {
						acc[curr.judgeGroupId] = curr.teamIds;
						return acc;
					},
					{} as Record<string, string[]>
				);
			})
			.catch((error) => {
				console.error('Failed to subscribe to reviewed teams:', error);
				app.addErrorNotice(errorToString(error));
			});

		return () => {
			console.log('Unsubscribing from reviewed teams');
			app.wrpcClient.judging.unsubscribeReviewedTeams.notify();
		};
	});

	$effect(() => {
		if (!isJudgingReady) return;
		sessionEpoch;

		console.log('Subscribing to submission caches', $state.snapshot(targetJudgeGroupIds));

		app.wrpcClient.judging.subscribeSubmissionCaches
			.mutation({ judgeGroupIds: targetJudgeGroupIds, exclusive: true })
			.then((data) => {
				subscriptions.allSubmissionCaches = data.reduce(
					(acc, curr) => {
						acc[curr.tiId ?? curr.enrId ?? curr.tnId ?? 'null'] = curr;
						return acc;
					},
					{} as Record<string, SubmissionCache>
				);
			})
			.catch((error) => {
				console.error('Failed to subscribe to submission caches:', error);
				app.addErrorNotice(errorToString(error));
			});

		return () => {
			console.log('Unsubscribing from submission caches');
			app.wrpcClient.judging.unsubscribeSubmissionCaches.notify();
		};
	});

	let judgeGuideNoticeStarted = false;
	$effect(() => {
		if (!isJudgingReady || judgeGuideNoticeStarted) return;
		const permit = app.getPermit();
		const essential = app.getEssentialData();
		if (!permit || !essential) return;

		const current = resolveJudgeGuideVersion(essential.judgeGuideVersion);
		const older = isJudgeGuideVersionOlderThanLatest(current);
		const kind = older ? 'older' : 'new';
		if (wasJudgeGuideNoticeDismissed(kind)) return;

		judgeGuideNoticeStarted = true;
		const epoch = judgeGuideNoticeEpoch();
		void dialogs
			.showAlert({
				title: older ? m.older_competition_judge_guide_title() : m.new_competition_judge_guide_title({ version: current }),
				message: older
					? m.older_competition_judge_guide_message({
							current,
							latest: LATEST_JUDGE_GUIDE_VERSION
						})
					: m.new_competition_judge_guide_message({ version: current }),
				confirmText: 'OK',
				confirmButtonClass: 'primary'
			})
			.then(() => {
				dismissJudgeGuideNotice(kind, epoch);
			});
	});

	$effect(() => {
		if (!isJudgingReady) return;
		sessionEpoch;

		console.log('Loading team photos');
		app.wrpcClient.media.listAllTeamPhotos
			.query()
			.then((photos) => {
				subscriptions.allTeamPhotos = photos.reduce(
					(acc, photo) => {
						acc[photo.id] = photo;
						return acc;
					},
					{} as Record<string, TeamPhoto>
				);
			})
			.catch((error) => {
				console.error('Failed to load team photos:', error);
				app.addErrorNotice(errorToString(error));
			});
	});
</script>

<svelte:head>
	<title>{m.workspace()} | Judges' Room</title>
</svelte:head>

<div class="flex h-screen flex-col bg-slate-100">
	<!-- Header -->
	<Header />

	<!-- Tab Bar -->
	<TabBar {allTabs} {activeTabId} onSwitchTab={switchTab} onCloseTab={closeTab} onReorderTabs={reorderTabs} />

	<!-- Main Content -->
	<main class="flex-1 overflow-hidden">
		{#each allTabs as tab (tab.id)}
			<div class="h-full w-full" class:hidden={activeTabId !== tab.id}>
				<tab.component isActive={activeTabId === tab.id} {...(tab as Record<string, any>).props} />
			</div>
		{/each}
	</main>
</div>
