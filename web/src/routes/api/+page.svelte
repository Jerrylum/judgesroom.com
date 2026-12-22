<script lang="ts">
	import { onMount } from 'svelte';
	import HomeFooter from '#lib/components/HomeFooter.svelte';
	import {
		API_SKILL_DOCS,
		API_USAGE_EXAMPLES,
		EXAMPLE_CATEGORIES,
		type ExampleCategory
	} from '#lib/api-guide.ts';

	const DEFAULT_ORIGIN = 'https://judgesroom.com';

	let apiOrigin = $state(DEFAULT_ORIGIN);
	let selectedCategory = $state<'all' | ExampleCategory>('all');
	let expandedIds = $state<Record<string, boolean>>({
		'invite-judges-email': true
	});
	let copiedKey = $state<string | null>(null);
	let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

	const filteredExamples = $derived(
		selectedCategory === 'all'
			? API_USAGE_EXAMPLES
			: API_USAGE_EXAMPLES.filter((example) => example.category === selectedCategory)
	);

	const curlExample = $derived(
		`curl ${apiOrigin}/api/v1/event \\\n  --header "Authorization: Bearer $JUDGESROOM_API_KEY"`
	);

	function categoryCount(categoryId: 'all' | ExampleCategory): number {
		if (categoryId === 'all') {
			return API_USAGE_EXAMPLES.length;
		}
		return API_USAGE_EXAMPLES.filter((example) => example.category === categoryId).length;
	}

	function toggleExample(id: string) {
		expandedIds = {
			...expandedIds,
			[id]: !expandedIds[id]
		};
	}

	function expandAllFiltered() {
		const next = { ...expandedIds };
		for (const example of filteredExamples) {
			next[example.id] = true;
		}
		expandedIds = next;
	}

	function collapseAllFiltered() {
		const next = { ...expandedIds };
		for (const example of filteredExamples) {
			next[example.id] = false;
		}
		expandedIds = next;
	}

	async function copyText(key: string, text: string) {
		if (typeof navigator === 'undefined' || !navigator.clipboard) {
			return;
		}
		try {
			await navigator.clipboard.writeText(text);
			copiedKey = key;
			if (copyResetTimer) {
				clearTimeout(copyResetTimer);
			}
			copyResetTimer = setTimeout(() => {
				copiedKey = null;
			}, 2000);
		} catch (error) {
			console.error('Failed to copy text:', error);
		}
	}

	function audienceBadgeClass(audience: string): string {
		if (audience === 'AI Agent') {
			return 'bg-indigo-50 text-indigo-700 ring-indigo-200';
		}
		if (audience === 'AI Agent / Script') {
			return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
		}
		return 'bg-amber-50 text-amber-800 ring-amber-200';
	}

	function scopeBadgeClass(scope: string): string {
		if (scope.endsWith(':write')) {
			return 'bg-amber-50 text-amber-900 border-amber-200';
		}
		return 'bg-slate-100 text-slate-700 border-slate-200';
	}

	onMount(() => {
		if (import.meta.env.DEV) {
			apiOrigin = `http://${window.location.hostname}:8787`;
		} else {
			apiOrigin = window.location.origin;
		}
		return () => {
			if (copyResetTimer) {
				clearTimeout(copyResetTimer);
			}
		};
	});
</script>

<svelte:head>
	<title>API & AI Agent Guide | judgesroom.com</title>
	<meta
		name="description"
		content="Use the Judges' Room API with an AI assistant or your own tools to set up judge groups, send personal judge invites, configure VEX Events tokens, manage awards, and generate award ceremony scripts."
	/>
</svelte:head>

<div class="min-h-screen bg-slate-100 text-slate-900">
	<!-- Top Navigation Bar -->
	<header class="border-b border-slate-800 bg-slate-900 text-slate-200">
		<div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
			<div class="flex items-center gap-3">
				<a href="/" class="text-lg font-bold tracking-tight text-white transition-colors hover:text-slate-200">
					judgesroom.com
				</a>
				<span class="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-300">API v1</span>
			</div>
			<nav class="flex flex-wrap items-center gap-5 text-sm">
				<a href="#examples" class="transition-colors hover:text-white">Usage Examples</a>
				<a href="#skills" class="transition-colors hover:text-white">AI Skills</a>
				<a href={`${apiOrigin}/api/docs`} rel="external" class="font-medium text-white underline underline-offset-4 hover:text-slate-200">
					API Reference
				</a>
			</nav>
		</div>
	</header>

	<!-- Hero Section -->
	<section class="bg-linear-to-br from-slate-800 to-slate-900 text-white">
		<div class="mx-auto max-w-6xl px-6 py-16 md:py-20">
			<div class="max-w-3xl">
				<p class="mb-3 inline-flex items-center rounded-full bg-slate-700/80 px-3 py-1 text-xs font-semibold tracking-wide text-slate-200 uppercase">
					REST API &amp; AI Assistant Workflows
				</p>
				<h1 class="mb-5 text-4xl font-bold tracking-tight md:text-5xl">
					Automate event setup &amp; judging workflows with the Judges’ Room API
				</h1>
				<p class="mb-8 text-lg leading-relaxed text-slate-200">
					Connect an AI assistant to set up judge groups, email personal join links, configure a VEX Events API Token, edit awards, or write your award ceremony script—or build live displays and custom tools directly against the OpenAPI v1 specification.
				</p>
				<div class="flex flex-wrap gap-3">
					<a href="#examples">
						<button type="button" class="primary bg-white! text-slate-900! hover:bg-slate-100!">
							Explore Usage Examples
						</button>
					</a>
					<a href={`${apiOrigin}/api/docs`} rel="external">
						<button type="button" class="lightweight border-slate-500! bg-slate-800/60! text-white! hover:bg-slate-700!">
							Interactive API Reference
						</button>
					</a>
					<a href={`${apiOrigin}/api/v1/openapi.json`} rel="external">
						<button type="button" class="lightweight border-slate-600! bg-transparent! text-slate-200! hover:bg-slate-800!">
							OpenAPI Spec (JSON)
						</button>
					</a>
				</div>
			</div>
		</div>
	</section>

	<main class="mx-auto max-w-6xl space-y-16 px-6 py-14">
		<!-- Two Quick-Start Paths -->
		<section aria-labelledby="quick-start-heading">
			<div class="mb-8">
				<h2 id="quick-start-heading" class="text-2xl font-bold text-slate-900 md:text-3xl">Two ways to get started</h2>
				<p class="mt-2 text-slate-600">
					You do not need to write code to benefit from the API. Choose the path that fits your role.
				</p>
			</div>

			<div class="grid gap-6 lg:grid-cols-2">
				<!-- Path A: AI Assistant -->
				<div class="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
					<div>
						<div class="mb-4 flex items-center justify-between gap-2">
							<span class="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
								No coding required
							</span>
							<span class="text-xs font-medium text-slate-500">For Judge Advisors &amp; Event Partners</span>
						</div>
						<h3 class="mb-2 text-xl font-semibold text-slate-900">Use with an AI assistant</h3>
						<p class="mb-5 text-sm leading-relaxed text-slate-600">
							Any AI assistant with web access (such as ChatGPT, Claude, or Cursor) can read our skill guides and OpenAPI document, then carry out setup or ceremony tasks with your approval.
						</p>
						<ol class="space-y-3 text-sm text-slate-700">
							<li class="flex gap-3">
								<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">1</span>
								<span>Pick a workflow from the <strong>Usage Examples</strong> list below and click <strong>Copy AI prompt</strong>.</span>
							</li>
							<li class="flex gap-3">
								<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">2</span>
								<span>Paste the prompt into your AI assistant along with either a <strong>scoped API key</strong> (from <strong>User Menu → API Keys</strong>) or your <strong>Judge Advisor join link</strong> so the agent can create a scoped key automatically.</span>
							</li>
							<li class="flex gap-3">
								<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">3</span>
								<span>Review the agent’s proposed plan before it writes changes, and revoke the API key anytime in <strong>API Keys</strong> when finished.</span>
							</li>
						</ol>
					</div>
					<div class="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
						<strong class="text-slate-800">Tip:</strong> When you only need the AI to read data (like auditing your room or drafting a ceremony script), create a read-only key with only the needed <code>:read</code> scopes.
					</div>
				</div>

				<!-- Path B: Direct REST API -->
				<div class="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
					<div>
						<div class="mb-4 flex items-center justify-between gap-2">
							<span class="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
								REST &amp; OpenAPI 3.0
							</span>
							<span class="text-xs font-medium text-slate-500">For Developers &amp; Event Tech</span>
						</div>
						<h3 class="mb-2 text-xl font-semibold text-slate-900">Build your own scripts &amp; displays</h3>
						<p class="mb-5 text-sm leading-relaxed text-slate-600">
							Every room API key is bound to one Judges’ Room—no room ID query parameter is needed on authenticated endpoints.
						</p>
						<ol class="mb-5 space-y-3 text-sm text-slate-700">
							<li class="flex gap-3">
								<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">1</span>
								<span>Create a key in the room under <strong>API Keys</strong>, or bootstrap one from a join link via <code>POST /api/v1/rooms/&#123;roomId&#125;/api-keys</code>.</span>
							</li>
							<li class="flex gap-3">
								<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">2</span>
								<span>Pass the key as <code>Authorization: Bearer jr_...</code> against <code>{apiOrigin}/api/v1/...</code>.</span>
							</li>
						</ol>

						<div class="overflow-hidden rounded-lg border border-slate-800 bg-slate-900 text-slate-100">
							<div class="flex items-center justify-between border-b border-slate-800 px-3.5 py-2 text-xs text-slate-400">
								<span>Example request</span>
								<button
									type="button"
									onclick={() => void copyText('curl', curlExample)}
									class="rounded px-2 py-0.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
								>
									{copiedKey === 'curl' ? 'Copied' : 'Copy'}
								</button>
							</div>
							<pre class="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed"><code>{curlExample}</code></pre>
						</div>
					</div>
					<div class="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
						<span>Base URL: <code class="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-800">{apiOrigin}</code></span>
						<a href={`${apiOrigin}/api/docs`} rel="external" class="font-medium text-slate-900 underline underline-offset-2 hover:text-slate-700">
							Try endpoints in Scalar →
						</a>
					</div>
				</div>
			</div>
		</section>

		<!-- Usage Examples Showcase -->
		<section id="examples" aria-labelledby="examples-heading" class="scroll-mt-8">
			<div class="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
				<div>
					<h2 id="examples-heading" class="text-2xl font-bold text-slate-900 md:text-3xl">
						What you can do with the API
					</h2>
					<p class="mt-2 max-w-3xl text-slate-600">
						Browse real workflows supported by the current v1 endpoints. Select any title to see how it works, which scopes it uses, and a ready-to-copy prompt for an AI assistant.
					</p>
				</div>
				<div class="flex shrink-0 items-center gap-2 text-xs">
					<button
						type="button"
						onclick={expandAllFiltered}
						class="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-50"
					>
						Expand all
					</button>
					<button
						type="button"
						onclick={collapseAllFiltered}
						class="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-50"
					>
						Collapse all
					</button>
				</div>
			</div>

			<!-- Category Filter Tabs -->
			<div class="mb-6 flex flex-wrap gap-2" role="tablist" aria-label="Filter usage examples by category">
				{#each EXAMPLE_CATEGORIES as category (category.id)}
					{@const active = selectedCategory === category.id}
					<button
						type="button"
						role="tab"
						aria-selected={active}
						onclick={() => (selectedCategory = category.id)}
						class="rounded-full px-4 py-1.5 text-sm font-medium transition-colors {active
							? 'bg-slate-900 text-white shadow-sm'
							: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}"
					>
						{category.label}
						<span class="ml-1.5 text-xs {active ? 'text-slate-300' : 'text-slate-500'}">
							{categoryCount(category.id)}
						</span>
					</button>
				{/each}
			</div>

			<!-- Expandable Usage Example Title List -->
			<div class="space-y-3">
				{#each filteredExamples as example, index (example.id)}
					{@const isExpanded = Boolean(expandedIds[example.id])}
					{@const promptText = example.buildPrompt(apiOrigin)}
					<article class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md">
						<button
							type="button"
							onclick={() => toggleExample(example.id)}
							aria-expanded={isExpanded}
							aria-controls={`example-panel-${example.id}`}
							class="flex w-full items-start justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-slate-50/80"
						>
							<div class="min-w-0 flex-1">
								<div class="mb-1.5 flex flex-wrap items-center gap-2">
									<span class="font-mono text-xs font-semibold text-slate-400">
										{String(index + 1).padStart(2, '0')}
									</span>
									<span class="rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset {audienceBadgeClass(example.audience)}">
										{example.audience}
									</span>
									{#if example.skillPath}
										<span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
											Includes AI skill guide
										</span>
									{/if}
								</div>
								<h3 class="text-lg font-semibold text-slate-900">{example.title}</h3>
								<p class="mt-1 text-sm text-slate-600">{example.tagline}</p>
							</div>
							<span
								class="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition-transform {isExpanded
									? 'rotate-180'
									: ''}"
								aria-hidden="true"
							>
								<svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
								</svg>
							</span>
						</button>

						{#if isExpanded}
							<div id={`example-panel-${example.id}`} class="border-t border-slate-100 bg-slate-50/60 px-5 py-5">
								<p class="mb-5 text-sm leading-relaxed text-slate-700">{example.summary}</p>

								<div class="grid gap-6 lg:grid-cols-2">
									<!-- How it works + metadata -->
									<div class="space-y-5">
										<div>
											<h4 class="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">How it works</h4>
											<ol class="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
												{#each example.steps as step (step)}
													<li>{step}</li>
												{/each}
											</ol>
										</div>

										<div>
											<h4 class="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">Required scopes</h4>
											<div class="flex flex-wrap gap-1.5">
												{#each example.scopes as scope (scope)}
													<code class="rounded-md border px-2 py-0.5 font-mono text-xs {scopeBadgeClass(scope)}">
														{scope}
													</code>
												{/each}
											</div>
										</div>

										<div>
											<h4 class="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">Endpoints used</h4>
											<div class="flex flex-wrap gap-1.5">
												{#each example.endpoints as endpoint (endpoint)}
													<code class="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-xs text-slate-700">
														{endpoint}
													</code>
												{/each}
											</div>
										</div>

										{#if example.skillPath || example.externalLink}
											<div class="flex flex-wrap items-center gap-4 pt-1 text-sm">
												{#if example.skillPath}
													<a
														href={`${apiOrigin}${example.skillPath}`}
														rel="external"
														class="font-medium text-slate-900 underline underline-offset-2 hover:text-slate-700"
													>
														View AI skill guide ({example.skillPath}) →
													</a>
												{/if}
												{#if example.externalLink}
													<a
														href={example.externalLink.href}
														target="_blank"
														rel="noopener noreferrer"
														class="font-medium text-indigo-700 underline underline-offset-2 hover:text-indigo-900"
													>
														{example.externalLink.label} ↗
													</a>
												{/if}
											</div>
										{/if}
									</div>

									<!-- Copy-ready AI prompt -->
									<div class="flex flex-col">
										<div class="mb-2 flex items-center justify-between gap-2">
											<h4 class="text-xs font-semibold tracking-wider text-slate-500 uppercase">
												Ready-to-paste AI prompt
											</h4>
											<button
												type="button"
												onclick={() => void copyText(`prompt-${example.id}`, promptText)}
												class="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-slate-800"
											>
												{copiedKey === `prompt-${example.id}` ? 'Copied!' : 'Copy AI prompt'}
											</button>
										</div>
										<pre class="flex-1 overflow-x-auto rounded-lg border border-slate-200 bg-white p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-800">{promptText}</pre>
									</div>
								</div>
							</div>
						{/if}
					</article>
				{/each}
			</div>
		</section>

		<!-- AI Agent Skills Directory -->
		<section id="skills" aria-labelledby="skills-heading" class="scroll-mt-8">
			<div class="mb-6">
				<h2 id="skills-heading" class="text-2xl font-bold text-slate-900 md:text-3xl">AI Agent Skill Guides</h2>
				<p class="mt-2 max-w-3xl text-slate-600">
					Each skill is a plain Markdown instruction file served directly by this host with live URLs filled in. Point your AI assistant at any skill URL so it follows the exact API schemas, confirmation steps, and safety guardrails.
				</p>
			</div>

			<div class="grid gap-4 md:grid-cols-2">
				{#each API_SKILL_DOCS as skill (skill.path)}
					{@const fullUrl = `${apiOrigin}${skill.path}`}
					<div class="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
						<div>
							<h3 class="text-base font-semibold text-slate-900">{skill.title}</h3>
							<p class="mt-1.5 text-sm leading-relaxed text-slate-600">{skill.description}</p>
							<div class="mt-3 flex flex-wrap gap-1.5">
								{#each skill.scopes as scope (scope)}
									<code class="rounded border px-1.5 py-0.5 font-mono text-[11px] {scopeBadgeClass(scope)}">
										{scope}
									</code>
								{/each}
							</div>
						</div>
						<div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
							<a
								href={fullUrl}
								rel="external"
								class="truncate font-mono text-xs text-slate-700 underline underline-offset-2 hover:text-slate-900"
							>
								{skill.path}
							</a>
							<button
								type="button"
								onclick={() => void copyText(`skill-${skill.path}`, fullUrl)}
								class="shrink-0 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
							>
								{copiedKey === `skill-${skill.path}` ? 'Copied URL' : 'Copy URL'}
							</button>
						</div>
					</div>
				{/each}
			</div>
		</section>
	</main>

	<HomeFooter />
</div>

<style lang="postcss">
	@reference 'tailwindcss';

	:global {
		body {
			@apply bg-slate-100;
		}
	}
</style>
