if (typeof window !== 'undefined') {
	async function resolveDemoData(resource: object) {
		await new Promise((resolve) => setTimeout(resolve, 250));
		return new Response(JSON.stringify(resource), { headers: { 'Content-Type': 'application/json' } });
	}

	function requestUrl(input: RequestInfo | URL): string | null {
		if (typeof input === 'string') return input;
		if (input instanceof URL) return input.toString();
		if (typeof input === 'object' && input !== null && 'url' in input) return input.url;
		return null;
	}

	const origin = window.fetch;
	window.fetch = async (input, init) => {
		const url = requestUrl(input);
		switch (url) {
			case 'https://events.vex.com/api/v2/events?sku[]=RE-VIQRC-24-9999':
				return resolveDemoData(await import('#lib/demo-data/roboteventsFetchEvents.json'));
			case 'https://events.vex.com/api/v2/events/59999':
				return resolveDemoData((await import('#lib/demo-data/roboteventsFetchEvents.json')).data[0]);
			case 'https://events.vex.com/api/v2/events/59999/teams?page=1&per_page=250':
				return resolveDemoData(await import('@judgesroom.com/robotevents/src/demo/roboteventsFetchTeams.json'));
			case 'https://events.vex.com/api/v2/events/59999/awards?page=1&per_page=250':
				return resolveDemoData(await import('#lib/demo-data/roboteventsFetchAwards.json'));
			case 'https://events.vex.com/api/v2/events/59999/divisions/1/rankings?page=1&per_page=250':
				return resolveDemoData(await import('@judgesroom.com/robotevents/src/demo/roboteventsFetchRanking.json'));
			case 'https://events.vex.com/api/v2/events/59999/divisions/1/finalistRankings?page=1&per_page=250':
				return resolveDemoData(await import('#lib/demo-data/roboteventsFetchFinalistRankings.json'));
			case 'https://events.vex.com/api/v2/events/59999/divisions/1/matches?page=1&per_page=250':
				return resolveDemoData(await import('@judgesroom.com/robotevents/src/demo/roboteventsFetchMatches.json'));
			case 'https://events.vex.com/api/v2/events/59999/skills?page=1&per_page=250':
				return resolveDemoData(await import('@judgesroom.com/robotevents/src/demo/roboteventsFetchSkills.json'));
			default:
				return origin(input, init);
		}
	};
}
