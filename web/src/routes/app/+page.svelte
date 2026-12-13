<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { app, AppUI, dialogs, googleAnalytics } from '#lib/index.svelte.ts';
	import EventSetup from '#lib/components/event-setup/EventSetup.svelte';
	import EventSettings from '#lib/components/event-setup/EventSettings.svelte';
	import Workspace from '#lib/components/workspace/Workspace.svelte';
	import RoleSelection from '#lib/components/role-selection/RoleSelection.svelte';
	import Loading from '#lib/components/loading/Loading.svelte';
	import Begin from '#lib/components/begin/Begin.svelte';
	import JoiningJudgesRoom from '#lib/components/joining-judges-room/JoiningJudgesRoom.svelte';
	import AlertDialog from '#lib/components/dialog/AlertDialog.svelte';
	import ConfirmationDialog from '#lib/components/dialog/ConfirmationDialog.svelte';
	import PromptDialog from '#lib/components/dialog/PromptDialog.svelte';
	import { errorToString, parseAuthTokenFromUrl, parseJudgesRoomUrl } from '#lib/utils.svelte.ts';
	import Notice from '#lib/components/notice/Notice.svelte';
	import Leaving from '#lib/components/leaving/Leaving.svelte';
	import I18n from '#lib/components/i18n/I18n.svelte';
	import { translateConnectionCloseReason } from '#lib/app.svelte.ts';

	const currentUser = $derived(app.getCurrentUser());
	const currentUserJudge = $derived(app.getCurrentUserJudge());

	$effect(() => {
		googleAnalytics.setEnabled(app.getPreferences().get('isGoogleAnalyticsEnabled'));
	});

	// Monitor user state changes
	$effect(() => {
		// Handle role deletion
		if (app.isJudgingReady() && currentUser && currentUser.role === 'judge' && !currentUserJudge) {
			app.unselectUser();
			if (app.isAccessControlEnabled()) {
				AppUI.appPhase = 'leaving';
				dialogs.showAlert({
					title: m.role_removed(),
					message: m.your_judge_access_was_revoked_ask_ja_for_a_new_link(),
					confirmText: 'OK',
					confirmButtonClass: 'primary'
				});
			} else {
				AppUI.appPhase = 'role_selection';
				dialogs.showAlert({
					title: m.role_removed(),
					message: m.your_judge_role_has_been_removed_please_select_a_new_role(),
					confirmText: 'OK',
					confirmButtonClass: 'primary'
				});
			}
		}
	});

	// $inspect(AppUI.appPhase);

	onMount(async () => {
		const roomIdFromUrl = parseJudgesRoomUrl(window.location.href);
		const authFromUrl = parseAuthTokenFromUrl(window.location.href);
		// Join link: /app?roomId=…&auth=… (or via /join redirect)
		if (roomIdFromUrl) {
			const existingPermit = app.getPermit();
			if (existingPermit?.roomId !== roomIdFromUrl || existingPermit?.authToken !== authFromUrl) {
				await handleJudgesRoomUrl();
				return;
			}

			// Clear join params from the address bar (roomId / auth).
			// Wait a tick so the router is initialized before goto replaces the URL.
			tick().then(() => {
				goto('/app', { shallow: true, replace: true });
			});
		}

		// In other cases, check if we can rejoin a stored permit
		// The stored permit should be the loaded when the app is loaded
		const existingPermit = app.getPermit();
		if (existingPermit) {
			await useStoredPermit();
			return;
		}

		// If we have no permit, show the choose action page
		AppUI.appPhase = 'begin';
	});

	async function handleJudgesRoomUrl() {
		try {
			AppUI.appPhase = 'joining_judges_room';
			await app.leaveJudgesRoom();
			await app.joinJudgesRoomFromUrl(window.location.href);

			// Clear join params from the address bar (roomId / auth)
			goto('/app', { shallow: true, replace: true });
		} catch (error) {
			console.error("Error joining Judges' Room from URL:", error);
			AppUI.appPhase = 'begin';

			const message = translateConnectionCloseReason(errorToString(error));
			if (message) {
				dialogs.showAlert({
					title: m.failed_to_join(),
					message,
					confirmButtonClass: 'primary'
				});
			}
		}
	}

	async function useStoredPermit() {
		try {
			AppUI.appPhase = 'joining_judges_room';
			await app.joinJudgesRoomWithStoredPermit();
		} catch (error) {
			// Permit in storage but couldn't be used
			console.error('Error rejoining stored permit:', error);
			AppUI.appPhase = 'begin';

			const message = translateConnectionCloseReason(errorToString(error));
			if (message) {
				dialogs.showAlert({
					title: m.failed_to_rejoin(),
					message,
					confirmButtonClass: 'primary'
				});
			}
		}
	}

	let notices = $derived(app.getNotices());
	let currentDialog = $derived(dialogs.currentDialog);

	function dismissNotice(id: string) {
		app.clearNotice(id);
	}
</script>

<I18n />

<div class="min-h-screen">
	{#if AppUI.appPhase === 'loading'}
		<Loading />
	{:else if AppUI.appPhase === 'begin'}
		<Begin />
	{:else if AppUI.appPhase === 'joining_judges_room'}
		<JoiningJudgesRoom />
	{:else if AppUI.appPhase === 'event_setup'}
		<EventSetup />
	{:else if AppUI.appPhase === 'event_settings'}
		<EventSettings />
	{:else if AppUI.appPhase === 'role_selection'}
		<RoleSelection />
	{:else if AppUI.appPhase === 'workspace'}
		<Workspace />
	{:else if AppUI.appPhase === 'leaving'}
		<Leaving />
	{/if}

	<!-- Notices -->
	{#if notices.length > 0}
		<div class="fixed right-4 bottom-4 z-50 flex flex-col items-end gap-2">
			{#each notices as notice (notice.id)}
				<Notice {notice} {dismissNotice} />
			{/each}
		</div>
	{/if}

	<!-- Dialog System -->
	{#if currentDialog}
		{#if currentDialog.type === 'alert'}
			<AlertDialog dialog={currentDialog} />
		{:else if currentDialog.type === 'confirmation'}
			<ConfirmationDialog dialog={currentDialog} />
		{:else if currentDialog.type === 'prompt'}
			<PromptDialog dialog={currentDialog} />
		{:else if currentDialog.type === 'custom'}
			{@const Component = currentDialog.component}

			<!-- <svelte:component this={currentDialog.component as any} {...currentDialog.props} /> -->
			<!-- https://svelte.dev/e/svelte_component_deprecated -->
			<Component {...currentDialog.props} />
		{/if}
	{/if}
</div>
