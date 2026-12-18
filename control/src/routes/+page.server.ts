import { env } from 'cloudflare:workers';
import type { GlobalPolicy } from '@judgesroom.com/worker/src/directory/policy-types';
import type { RoomDirectoryListItem } from '@judgesroom.com/worker/src/directory/list-item';
import { readGlobalActivity, type GlobalActivitySummary } from '#lib/activity.ts';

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
		return { backfill: await env.ROOM_ADMIN.backfillPage(), policy: undefined, policyError: undefined };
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
	}
};
