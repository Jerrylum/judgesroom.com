import { env } from 'cloudflare:workers';
import type { RoomDirectoryListItem } from '@judgesroom.com/worker/src/directory/list-item';
import { readRoomActivity, type RoomActivityHistory } from '#lib/activity.ts';

export async function load({ params }): Promise<{ room: RoomDirectoryListItem | null; activity: RoomActivityHistory | null }> {
	const [room, activity] = await Promise.all([
		env.ROOM_ADMIN.getRoom(params.durableObjectId),
		readRoomActivity(env, params.durableObjectId)
	]);
	return { room, activity };
}

export const actions = {
	refresh: async ({ params }) => {
		return env.ROOM_ADMIN.refreshRoom(params.durableObjectId);
	},
	suspend: async ({ params, locals, request }) => {
		return apply(params.durableObjectId, locals.operator, request, { action: 'suspend' });
	},
	resume: async ({ params, locals, request }) => {
		return apply(params.durableObjectId, locals.operator, request, { action: 'resume' });
	},
	reset: async ({ params, locals, request }) => {
		return apply(params.durableObjectId, locals.operator, request, { action: 'reset' });
	},
	budget: async ({ params, locals, request }) => {
		const form = await request.formData();
		const cap = Number(form.get('cap'));
		const refill = Number.isFinite(cap) ? Math.max(1, Math.round(cap / 6)) : NaN;
		return env.ROOM_ADMIN.applyRoomPolicy({
			durableObjectId: params.durableObjectId,
			command: { action: 'budget', cap, refill },
			operator: locals.operator,
			reason: String(form.get('reason') ?? '')
		});
	},
	destroy: async ({ params, locals, request }) => {
		const form = await request.formData();
		return env.ROOM_ADMIN.destroyRoom({
			durableObjectId: params.durableObjectId,
			operator: locals.operator,
			reason: String(form.get('reason') ?? ''),
			eventName: String(form.get('eventName') ?? ''),
			syncedAt: Number(form.get('syncedAt'))
		});
	}
};

async function apply(
	durableObjectId: string,
	operator: string,
	request: Request,
	command: { action: 'suspend' } | { action: 'resume' } | { action: 'reset' }
) {
	const form = await request.formData();
	return env.ROOM_ADMIN.applyRoomPolicy({
		durableObjectId,
		command,
		operator,
		reason: String(form.get('reason') ?? '')
	});
}
