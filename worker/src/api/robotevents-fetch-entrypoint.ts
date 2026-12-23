import { WorkerEntrypoint } from 'cloudflare:workers';
import { downloadRobotEventsForRoom, type RobotEventsDownloadJob } from './robotevents-fetch';

/**
 * Internal download for a room that already claimed a fetch lease.
 * `startDownload` returns immediately so the Durable Object does not wait on VEX Events.
 */
export class RobotEventsFetch extends WorkerEntrypoint<Env> {
	async startDownload(job: RobotEventsDownloadJob): Promise<void> {
		this.ctx.waitUntil(this.runDownload(job));
	}

	private async runDownload(job: RobotEventsDownloadJob): Promise<void> {
		const stub = this.env.WEBSOCKET_HIBERNATION_SERVER.get(this.env.WEBSOCKET_HIBERNATION_SERVER.idFromName(job.roomId));
		try {
			const payload = await downloadRobotEventsForRoom(
				this.env,
				job.roomId,
				await stub.getRoomRobotEventsApiToken(),
				job.eventId,
				job.divisionId,
				job.resources
			);
			await stub.acceptRobotEventsServerFetch({
				state: 'RESULT',
				fetchingStarted: job.fetchingStarted,
				payload
			});
		} catch (error) {
			console.error('Failed to download VEX Events for a room', error);
			await stub.acceptRobotEventsServerFetch({
				state: 'FETCH_FAILED',
				fetchingStarted: job.fetchingStarted,
				resources: job.resources
			});
		}
	}
}
