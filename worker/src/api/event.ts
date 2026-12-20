import { EVENT_READ_SCOPE, EVENT_WRITE_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import { normalizeRubricScoreStep } from '@judgesroom.com/protocol/src/event';
import {
	EventResponseSchema,
	PatchEventRequestSchema,
	type EventApiError,
	type EventResponse
} from '@judgesroom.com/protocol/src/room-api';
import { findApiKeyByKeyId, markApiKeyUsed } from '../api-keys-store';
import { metadata } from '../db/schema';
import { getRoomState } from '../routes/essential';
import { reconcileNotebookStatusesForMethodChange } from '../routes/team';
import type { DatabaseOrTransaction, ServerContext } from '../server-router';
import { transaction } from '../utils';

function unauthorized(): Response {
	return new Response('Unauthorized', { status: 401 });
}

function invalid(error: EventApiError['error']): Response {
	return Response.json({ error } satisfies EventApiError, { status: 400 });
}

async function loadEvent(db: DatabaseOrTransaction): Promise<EventResponse | null> {
	const [event] = await db
		.select({
			eventName: metadata.eventName,
			program: metadata.program,
			division: metadata.divisionId,
			eventGradeLevel: metadata.eventGradeLevel,
			judgingMethod: metadata.judgingMethod,
			notebookSubmissionMethod: metadata.notebookSubmissionMethod,
			notebookRubricScoreStep: metadata.notebookRubricScoreStep,
			interviewRubricScoreStep: metadata.interviewRubricScoreStep,
			judgingStep: metadata.judgingStep,
			robotEventsSku: metadata.robotEventsSku,
			robotEventsEventId: metadata.robotEventsEventId
		})
		.from(metadata)
		.limit(1);
	if (!event) {
		return null;
	}

	return EventResponseSchema.parse({
		...event,
		notebookRubricScoreStep: normalizeRubricScoreStep(event.notebookRubricScoreStep),
		interviewRubricScoreStep: normalizeRubricScoreStep(event.interviewRubricScoreStep)
	});
}

async function broadcastRoomState(ctx: ServerContext): Promise<void> {
	const message = await getRoomState(ctx.db);
	ctx.network.broadcastNotification({ kind: 'notification', path: 'onEventSetupUpdate', input: message });
}

/** Look up the key, require event:read, and return the public event identity. */
export async function readEvent(db: DatabaseOrTransaction, keyIdHex: string): Promise<EventResponse | null> {
	const key = await findApiKeyByKeyId(db, keyIdHex);
	if (!key || !key.scopes.includes(EVENT_READ_SCOPE)) {
		return null;
	}

	const event = await loadEvent(db);
	if (!event) {
		return null;
	}

	await markApiKeyUsed(db, key.id);
	return event;
}

/** Update event name, judging method, notebook submission method, and rubric score steps. */
export async function patchEventForApi(ctx: ServerContext, keyIdHex: string, body: unknown): Promise<Response> {
	const key = await findApiKeyByKeyId(ctx.db, keyIdHex);
	if (!key || !key.scopes.includes(EVENT_WRITE_SCOPE)) {
		return unauthorized();
	}

	const parsed = PatchEventRequestSchema.safeParse(body);
	if (!parsed.success) {
		return invalid('invalid_request');
	}

	const current = await loadEvent(ctx.db);
	if (!current) {
		return unauthorized();
	}

	const next = {
		eventName: parsed.data.eventName ?? current.eventName,
		judgingMethod: parsed.data.judgingMethod ?? current.judgingMethod,
		notebookSubmissionMethod: parsed.data.notebookSubmissionMethod ?? current.notebookSubmissionMethod,
		notebookRubricScoreStep: normalizeRubricScoreStep(parsed.data.notebookRubricScoreStep ?? current.notebookRubricScoreStep),
		interviewRubricScoreStep: normalizeRubricScoreStep(parsed.data.interviewRubricScoreStep ?? current.interviewRubricScoreStep)
	};

	const nameChanged = next.eventName !== current.eventName;
	const methodChanged = next.notebookSubmissionMethod !== current.notebookSubmissionMethod;
	const changed =
		nameChanged ||
		next.judgingMethod !== current.judgingMethod ||
		methodChanged ||
		next.notebookRubricScoreStep !== current.notebookRubricScoreStep ||
		next.interviewRubricScoreStep !== current.interviewRubricScoreStep;

	if (changed) {
		await transaction(ctx.db, async (tx) => {
			await tx.update(metadata).set(next);
			if (methodChanged) {
				await reconcileNotebookStatusesForMethodChange(tx, current.notebookSubmissionMethod, next.notebookSubmissionMethod);
			}
		});
		if (nameChanged) {
			await ctx.directory.sync();
		}
		await broadcastRoomState(ctx);
	}

	await markApiKeyUsed(ctx.db, key.id);
	const event = await loadEvent(ctx.db);
	if (!event) {
		return unauthorized();
	}
	return Response.json(event);
}
