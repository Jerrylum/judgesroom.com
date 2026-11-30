import { EVENT_READ_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import type { EventResponse } from '@judgesroom.com/protocol/src/room-api';
import { findApiKeyByKeyId, markApiKeyUsed } from '../api-keys-store';
import { metadata } from '../db/schema';
import type { DatabaseOrTransaction } from '../server-router';

/** Look up the key, require event:read, and return the public event identity. */
export async function readEvent(db: DatabaseOrTransaction, keyIdHex: string): Promise<EventResponse | null> {
	const key = await findApiKeyByKeyId(db, keyIdHex);
	if (!key || !key.scopes.includes(EVENT_READ_SCOPE)) {
		return null;
	}

	const [event] = await db
		.select({
			eventName: metadata.eventName,
			program: metadata.program,
			division: metadata.divisionId,
			eventGradeLevel: metadata.eventGradeLevel,
			judgingMethod: metadata.judgingMethod,
			notebookSubmissionMethod: metadata.notebookSubmissionMethod,
			judgingStep: metadata.judgingStep,
			robotEventsSku: metadata.robotEventsSku,
			robotEventsEventId: metadata.robotEventsEventId
		})
		.from(metadata)
		.limit(1);
	if (!event) {
		return null;
	}

	await markApiKeyUsed(db, key.id);
	return event;
}
