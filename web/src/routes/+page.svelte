<script lang="ts">
	import HomeFooter from '#lib/components/HomeFooter.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { setLocale, getLocale, type Locale } from '#lib/paraglide/runtime.js';

	const props = $props();

	function handleLanguageChange(event: Event) {
		const target = event.target as HTMLSelectElement;
		const language = target.value;
		setLocale(language as Locale, { reload: true });
	}
</script>

<svelte:head>
	<title>{m.home()} | judgesroom.com</title>
</svelte:head>

<div class="relative min-h-screen bg-slate-100">
	<!-- Language Selector -->
	<div class="absolute top-4 right-4 p-1">
		<select
			onchange={handleLanguageChange}
			value={getLocale()}
			class="rounded border border-slate-300 bg-white/90 px-2 py-1 text-sm text-slate-700 shadow-sm backdrop-blur-sm"
		>
			<option value="en">English</option>
			<option value="zh-hk">繁體中文 (香港)</option>
			<option value="zh-cn">简体中文 (中国大陆)</option>
		</select>
	</div>
	<!-- Hero Section -->
	<div class="bg-linear-to-br from-slate-800 to-slate-900 text-white">
		<div class="mx-auto max-w-6xl px-6 py-16 md:py-24">
			<div class="text-center">
				<h1 class="mb-6 text-5xl font-bold md:text-6xl">judgesroom.com</h1>
				<p class="mb-8 text-xl text-slate-300 md:text-2xl">{m.home_hero_subtitle()}</p>
				<p class="mx-auto mb-10 max-w-3xl text-lg leading-relaxed text-slate-200">
					{m.home_hero_description()}
				</p>
				<div class="flex flex-col justify-center gap-4 sm:flex-row">
					<a href="/app">
						<button class="primary w-full sm:w-auto">{m.home_get_started()}</button>
					</a>
					<a href="https://github.com/Jerrylum/judgesroom.com" target="_blank" rel="noopener noreferrer">
						<button class="lightweight w-full sm:w-auto">{m.home_view_on_github()}</button>
					</a>
				</div>
			</div>
		</div>
	</div>

	<!-- Introduction Video Section -->
	<div class="mx-auto max-w-6xl px-6 py-16">
		<div class="mb-12 text-center">
			<h2 class="mb-4 text-3xl font-bold text-slate-900 md:text-4xl">{m.home_introduction()}</h2>
			<p class="mx-auto max-w-2xl text-lg text-gray-600">{m.home_introduction_description()}</p>
		</div>

		<div class="rounded-lg bg-white p-4 shadow-lg md:p-8">
			<div class="aspect-video w-full overflow-hidden rounded-lg bg-slate-200">
				<iframe
					class="h-full w-full"
					src="https://www.youtube.com/embed/5yMKsyINEV8"
					title={m.home_introduction()}
					frameborder="0"
					allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
					allowfullscreen
				></iframe>
			</div>
		</div>
	</div>

	<!-- Training Videos Section -->
	<div class="bg-white py-16">
		<div class="mx-auto max-w-6xl px-6">
			<div class="mb-12 text-center">
				<h2 class="mb-4 text-3xl font-bold text-slate-900 md:text-4xl">{m.home_training_resources()}</h2>
				<p class="mx-auto max-w-2xl text-lg text-gray-600">{m.home_training_resources_description()}</p>
			</div>

			<div class="grid gap-8 md:grid-cols-2">
				<!-- Judges Training Video -->
				<div class="rounded-lg bg-slate-50 p-6 shadow-md transition-shadow hover:shadow-lg">
					<div class="mb-4 flex items-center">
						<div class="mr-4 rounded-full bg-slate-200 p-3">
							<svg class="h-8 w-8 text-slate-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
								></path>
							</svg>
						</div>
						<h3 class="text-2xl font-semibold text-slate-900">{m.home_judges_training()}</h3>
					</div>
					<p class="mb-6 text-gray-600">
						{m.home_judges_training_description()}
					</p>
					<a
						href="https://youtu.be/edcUYB6azpo"
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex items-center font-medium text-slate-800 transition-colors hover:text-slate-600"
					>
						<span>{m.home_watch_training_video()}</span>
						<svg class="ml-2 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
						</svg>
					</a>
				</div>

				<!-- Judge Advisor Training Video -->
				<div class="rounded-lg bg-slate-50 p-6 shadow-md transition-shadow hover:shadow-lg">
					<div class="mb-4 flex items-center">
						<div class="mr-4 rounded-full bg-slate-200 p-3">
							<svg class="h-8 w-8 text-slate-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
								></path>
							</svg>
						</div>
						<h3 class="text-2xl font-semibold text-slate-900">{m.home_judge_advisor_training()}</h3>
					</div>
					<p class="mb-6 text-gray-600">
						{m.home_judge_advisor_training_description()}
					</p>
					<a
						href="https://youtu.be/2Q1_JeI2i-U"
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex items-center font-medium text-slate-800 transition-colors hover:text-slate-600"
					>
						<span>{m.home_watch_training_video()}</span>
						<svg class="ml-2 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
						</svg>
					</a>
				</div>
			</div>
		</div>
	</div>

	<!-- Features Highlight -->
	<!-- <div class="mx-auto max-w-6xl px-6 py-16">
		<div class="mb-12 text-center">
			<h2 class="mb-4 text-3xl font-bold text-slate-900 md:text-4xl">Key Features</h2>
		</div>

		<div class="grid gap-8 md:grid-cols-3">
			<div class="rounded-lg bg-white p-6 shadow-md">
				<div class="mb-4 text-slate-700">
					<svg class="h-12 w-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
						></path>
					</svg>
				</div>
				<h3 class="mb-2 text-xl font-semibold text-slate-900">Digital Rubrics</h3>
				<p class="text-gray-600">Submit and manage interview and engineering notebook rubrics digitally, eliminating paper workflows.</p>
			</div>

			<div class="rounded-lg bg-white p-6 shadow-md">
				<div class="mb-4 text-slate-700">
					<svg class="h-12 w-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
						></path>
					</svg>
				</div>
				<h3 class="mb-2 text-xl font-semibold text-slate-900">Real-time Collaboration</h3>
				<p class="text-gray-600">Share the same Judges' Room across multiple devices for seamless team collaboration.</p>
			</div>

			<div class="rounded-lg bg-white p-6 shadow-md">
				<div class="mb-4 text-slate-700">
					<svg class="h-12 w-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
						></path>
					</svg>
				</div>
				<h3 class="mb-2 text-xl font-semibold text-slate-900">Confidentiality</h3>
				<p class="text-gray-600">Keep all judging materials secure and easily destroy them after the event, ensuring GRSF compliance.</p>
			</div>
		</div>
	</div> -->

	<!-- CTA Section -->
	<div class="bg-slate-800 py-16 text-white">
		<div class="mx-auto max-w-4xl px-6 text-center">
			<h2 class="mb-4 text-3xl font-bold md:text-4xl">{m.home_cta_title()}</h2>
			<p class="mb-8 text-lg text-slate-300">{m.home_cta_description()}</p>
			<div class="flex flex-col justify-center gap-4 sm:flex-row">
				<a href="/app">
					<button class="primary w-full sm:w-auto">{m.home_launch_application()}</button>
				</a>
				<a href="/privacy">
					<button class="lightweight w-full sm:w-auto">{m.home_privacy_security()}</button>
				</a>
				<a href="/changelog">
					<button class="lightweight w-full sm:w-auto">{m.home_changelog()}</button>
				</a>
				<a href="/api">
					<button class="lightweight w-full sm:w-auto">{m.home_api_docs()}</button>
				</a>
			</div>
		</div>
	</div>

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
