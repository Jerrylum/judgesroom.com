import { beforeAll, describe, expect, it } from 'vitest';
import { Client, type VexEventsClient } from 'events.vex';
import {
	downloadRobotEventsResources,
	getEventDivisionMatches,
	getEventDivisionRankings,
	getEventJoinedTeams,
	getEventSkills
} from './download';

/** Public token. The web client uses the same one. */
const PUBLIC_ROBOTEVENTS_TOKEN = `eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.eyJhdWQiOiIzIiwianRpIjoiMTdmMzZkZTUyOGI1ODE4YzMzMWY0YTM4YWE3MGYyMjNkYzdlNTY0OWQxMWFjZmZkNGFiZmU1NDM4NWYwYmQzMmUzNzIyY2RjODAyMjU5ZWQiLCJpYXQiOjE3NjAwMzA1NjMuMzA1MzkzOSwibmJmIjoxNzYwMDMwNTYzLjMwNTM5NjEsImV4cCI6MjcwNjcxNTM2My4yOTYyNzYxLCJzdWIiOiIxNTIwNzAiLCJzY29wZXMiOltdfQ.fU2Yb5sGBwWWQuXSPxTM7U0hPqr02hVUJnFiQBhlxGX3s6vwIiD9g7SBMH1Wmyhpwqw4a-9pmYYrFQV6tMX4MY2Aq7jUvieyTm5Jj763ybV_du_5lPQRMhCjpsJnWJ1YEMszqaKsUBleahlOOtdIjmSz3c3v6eEC-52rmrKNNf2Oke1vlufaCxjYl42MZxg8EFSKr2KK8_6FQ9jI8loXx9I51KV927Na3exdca09t80qqfFtsTo9BLja7YYw7WAuVozM9fZWe39zc0R2W9VpJO8LYVsNCF72J2SzGmoj5mkpFd1L2cxCWSeAw3qHSxdwsYRwf5WS25bu5qlA_z9mpGzFW-hYhDLTdkLLiwRUTCr7MUEiKvZmi8O8qb1J1od_Mh6oyesrW11QYoXze1BCgt-aExgn70_shiCGxMfZMIV32CzEFxE32YnqZx5eMrTgTqrVjsZ9EvQ-oyCkxYUUwhyy_JZDeywKs-aZU9uhG2-D8LYvDgemTAZMzcn0groFYgG23OVYFfCkrRDsji5D8Jna7Tvm5ogFz6J2GhJ8kCfpSYrmBI6dYcs34XDFcBJO9tPtiG8aURzVHlB8WpukqIBU7a04UqaYi5yWl9_G6Y51phuy64KFKor3jB08b-Pg66P5eN6yqRPRXXwy5flXjCVPe2Xxw3GERUBdbgLDxDw`;

const EVENT_SKU = 'RE-VIQRC-24-8288';

describe('VEX Events download', () => {
	let client: VexEventsClient;
	let eventId = 0;

	beforeAll(async () => {
		client = Client({ authorization: { token: PUBLIC_ROBOTEVENTS_TOKEN } });
		const result = await client.events.getBySKU(EVENT_SKU);
		if (!result.data) throw new Error('Event not found');
		eventId = result.data.id;
	});

	it('lists joined teams', async () => {
		const teams = await getEventJoinedTeams(client, eventId);
		expect(teams.map((team) => team.id)).toMatchSnapshot();
	});

	it('lists rankings for one division', async () => {
		expect(await getEventDivisionRankings(client, eventId, 1)).toMatchSnapshot();
	});

	it('lists skills', async () => {
		expect(await getEventSkills(client, eventId)).toMatchSnapshot();
	});

	it('lists matches for one division', async () => {
		expect(await getEventDivisionMatches(client, eventId, 1)).toMatchSnapshot();
	});

	it('downloads the requested resources', async () => {
		const payload = await downloadRobotEventsResources(client, eventId, 1, ['teams', 'rankings', 'skills', 'matches']);
		expect(payload).toMatchSnapshot();
	});

	it('downloads only the requested resources', async () => {
		const payload = await downloadRobotEventsResources(client, eventId, 1, ['rankings']);
		expect(Object.keys(payload)).toEqual(['rankings']);
		expect(payload.rankings).toEqual(await getEventDivisionRankings(client, eventId, 1));
	});
});
