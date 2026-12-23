import { env } from 'cloudflare:workers';
import type { GlobalPolicy } from '@judgesroom.com/worker/src/directory/policy-types';
import type { RoomDirectoryListItem } from '@judgesroom.com/worker/src/directory/list-item';
import { readGlobalActivity, type GlobalActivitySummary } from '#lib/activity.ts';
import { runBackfillPage } from '#lib/backfill.ts';

export async function load(): Promise<{
	rooms: RoomDirectoryListItem[];
	policy?: GlobalPolicy;
	policyError?: string;
	usage: GlobalActivitySummary | null;
}> {
	const [rooms, result, usage] = await Promise.all([
		env.ROOM_ADMIN.listRooms(),
		env.ROOM_ADMIN.getGlobalPolicy(),
		readGlobalActivity(env)
	]);
	if (result.unavailable) {
		return { rooms, policyError: result.error ?? 'Could not read the switches', usage };
	}
	return { rooms, policy: result.policy, usage };
}

export const actions = {
	backfill: async () => {
		return { backfill: await runBackfillPage(env, env.ROOM_ADMIN), policy: undefined, policyError: undefined };
	},
	policy: async ({ locals, request }) => {
		const form = await request.formData();
		const result = await env.ROOM_ADMIN.setGlobalPolicy({
			roomCreation: form.get('roomCreation') === 'on',
			photoUploads: form.get('photoUploads') === 'on',
			operator: locals.operator,
			reason: String(form.get('reason') ?? '')
		});
		return {
			backfill: undefined,
			policy: result.unavailable ? undefined : result.policy,
			policyError: result.error
		};
	},
	suspend: (event) => roomAction(event, 'suspend'),
	resume: (event) => roomAction(event, 'resume'),
	reset: (event) => roomAction(event, 'reset'),
	budget: async (event) => {
		const form = await event.request.formData();
		const cap = Number(form.get('cap'));
		const refill = Number.isFinite(cap) ? Math.max(1, Math.round(cap / 6)) : NaN;
		const result = await env.ROOM_ADMIN.applyRoomPolicy({
			durableObjectId: String(form.get('durableObjectId') ?? ''),
			command: { action: 'budget', cap, refill },
			operator: event.locals.operator,
			reason: String(form.get('reason') ?? '')
		});
		return { roomActionError: result.error };
	},
	destroy: async (event) => {
		const form = await event.request.formData();
		const result = await env.ROOM_ADMIN.destroyRoom({
			durableObjectId: String(form.get('durableObjectId') ?? ''),
			operator: event.locals.operator,
			reason: String(form.get('reason') ?? ''),
			eventName: String(form.get('eventName') ?? ''),
			syncedAt: Number(form.get('syncedAt'))
		});
		return { roomActionError: result.error };
	}
};

async function roomAction(event: { locals: App.Locals; request: Request }, action: 'suspend' | 'resume' | 'reset') {
	const form = await event.request.formData();
	const result = await env.ROOM_ADMIN.applyRoomPolicy({
		durableObjectId: String(form.get('durableObjectId') ?? ''),
		command: { action },
		operator: event.locals.operator,
		reason: String(form.get('reason') ?? '')
	});
	return { roomActionError: result.error };
}
