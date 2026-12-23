<svelte:head>
	<title>Changelog | Judges' Room</title>
</svelte:head>

<div class="min-h-screen">
	<div class="flex h-screen flex-col bg-slate-100">
		<div class="flex flex-1 flex-col items-center justify-start p-8">
			<div class="w-full max-w-4xl">
				<h1 class="mb-8 text-center text-4xl font-bold">Changelog</h1>

				<div class="space-y-8 rounded-lg bg-white p-8 shadow-md">
					<div>
						<p class="leading-relaxed text-gray-700">All notable changes to judgesroom.com.</p>
					</div>

					<div>
						<h2 class="mb-1 text-2xl font-semibold">2.7.0</h2>
						<p class="mb-4 text-sm text-gray-500">23 December 2026</p>
						<p class="mb-4 leading-relaxed text-gray-700">
							New rooms follow <strong>Competition Judge Guide 2026.12.16</strong>. Existing rooms are now edited from a dedicated
							<strong>Event Settings</strong> view, and the room API covers full event setup, awards, access control, and VEX Events tokens.
						</p>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Added</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									<strong>Competition Judge Guide 2026.12.16</strong> for new rooms. Only the Excellence, Design, and Innovate Awards
									require a Fully Developed Engineering Notebook; Think, Amaze, Build, Create, Judges, and Inspire no longer require a
									notebook. Rooms created earlier keep their existing 1.0 or 2.0 rules. The room's guide version is shown in
									<strong>Event Settings</strong> and <strong>Overview</strong>.
								</li>
								<li>
									<strong>Simplified Chinese (简体中文)</strong> is now available in the language selector alongside English and Traditional
									Chinese.
								</li>
								<li>
									<strong>Room VEX Events API Token.</strong> Under <strong>VEX Events connection</strong> in Event Settings, a Judge Advisor
									can save the room's own VEX Events API Token instead of using the shared token pool, or enter a token to retry an import after
									a rate limit. Once saved, the token is never shown again.
								</li>
								<li>
									<strong>Preparation checklist</strong> on <strong>Overview</strong> highlighting setup left before judging, including unassigned
									teams, judge groups without judges, and missing notebook links.
								</li>
								<li>
									<strong>Expanded Room API</strong> endpoints to update event settings, assign teams to event groups, read and replace the award
									list, read personal join links, toggle access control, rotate Judge Advisor or judge tokens, and set or clear the room's private
									VEX Events API Token. Join-link tokens are returned only while access control is on.
								</li>
								<li>
									A public <strong>API Guide</strong> page with copy-ready workflows and AI agent skill documents for inviting judges, building
									conflict-free judge groups, setting up a VEX Events token, and generating award ceremony scripts.
								</li>
							</ul>
						</div>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Changed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									Creating a new room now walks through a shorter setup (Event, Judging, Awards, and Room access). Teams can stay unassigned
									during setup and be placed on judge groups later from the <strong>Judges</strong> tab or Event Settings.
								</li>
								<li>
									Editing an existing room opens <strong>Event Settings</strong> with separate pages for <strong>Event</strong>,
									<strong>Judging</strong>, <strong>Teams</strong>, <strong>Judges</strong>, <strong>Awards</strong>,
									<strong>Room access</strong>, <strong>VEX Events connection</strong>, and <strong>API Keys</strong>. Each page saves on
									its own, prompts before leaving unsaved changes, and collapses into a menu drawer on phones.
								</li>
								<li>
									<strong>API Keys</strong> moved from the workspace menu into <strong>Event Settings</strong>.
								</li>
								<li>
									The <strong>Judges</strong> tab displays one judge group at a time instead of one long list. Search highlights matches in other
									groups, new groups stay at the end of the list, and groups can be renamed directly from the tab.
								</li>
								<li>
									Traditional Chinese notebook statuses now read <strong>待完善</strong> and <strong>完整</strong>.
								</li>
								<li>
									When a room has its own VEX Events API Token, or the server has a private token pool, the room downloads rankings, teams,
									skills, and matches itself. Browsers no longer send those results back to the room.
								</li>
							</ul>
						</div>

						<div>
							<h3 class="mb-3 text-xl font-semibold">Fixed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>Devices reconnecting after a room wakes from hibernation keep their real device ID instead of showing as unknown.</li>
								<li>
									Traditional Chinese save buttons and unsaved-change prompts now use <strong>保存</strong> instead of
									<strong>成功</strong>, and rubric totals stay on one line in Chinese.
								</li>
								<li>
									Refreshing VEX Events data no longer reports success from the previous copy after a failed or expired download.
								</li>
								<li>
									A browser with a wrong clock no longer ends a VEX Events wait early or keeps waiting after the room has released the
									download.
								</li>
							</ul>
						</div>
					</div>

					<div>
						<h2 class="mb-1 text-2xl font-semibold">2.6.0</h2>
						<p class="mb-4 text-sm text-gray-500">30 November 2026</p>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Added</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									A Judge Advisor can connect Judges' Room to an external tool via <strong>API Keys</strong>. Once connected, the tool can
									see the event and the teams. If the Judge Advisor allows it, the tool can also see and change judges and judge groups.
									Award winners stay hidden until they are published from <strong>Award Winners</strong>, and they can be hidden again
									later. A room can have up to 10 API keys. Removing one frees a spot.
								</li>
								<li>
									An AI agent can connect to Judges' Room and help the Judge Advisor set up judges and groups from a volunteer roster.
									Skills for AI agents are in <strong>API Docs</strong>, linked from the homepage.
								</li>
								<li>
									In event setup, choose whether engineering notebooks are opened from a link or checked in as a physical notebook. A
									digital team with no link is <strong>Not Submitted</strong>, and a link that does not open can be marked without starting
									a rubric. A physical notebook is marked <strong>Submitted</strong> before it is scored. Scoring a notebook sets it to
									<strong>Developing</strong>. Rooms already created stay on digital notebooks.
								</li>
								<li>
									A Judge Advisor signed in to VEX Events can download this event's Digital Engineering Notebook Links report from the
									import section.
								</li>
								<li>
									<strong>Match Schedule</strong> lists the division's matches in time order. Judges see their assigned teams highlighted and
									can open a notebook or interview rubric from the row. Judge advisors see every match. The tab is available when the room is
									linked to a VEX Events division.
								</li>
								<li>
									On a notebook or interview rubric, each award is a row of five stars. Click the rightmost filled star again to clear that
									ranking. The ranking table for the whole group is unchanged.
								</li>
								<li>
									On <strong>Award Winners</strong>, fill performance awards from VEX Events. IQ uses the finalist rankings. V5 uses the
									elimination results, including a series played over more than one match. Filling stops when a result is missing, tied, or
									does not match the award.
								</li>
								<li>
									<strong>Event Overview</strong> links to this event's page on VEX Events, and to the judge guide in the Global Robotics Library.
								</li>
							</ul>
						</div>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Changed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									A room holds at most <strong>100 judges</strong> and <strong>20 judge groups</strong>. The room refuses another one past
									that. Renaming a judge or a group, moving a judge, and moving teams between groups are still allowed.
								</li>
								<li>
									If the room is asked to save or open too much at once, it asks everyone to wait a moment and try again. A notebook note
									can be up to 5,000 characters, and a notebook link up to 200. A notebook spreadsheet that cannot be imported shows which
									rows need to be fixed.
								</li>
								<li>
									An invite link for a room that was never created asks whether the link is correct. When the room refuses someone, the page
									says why. The person who leaves does not see a message that they were removed.
								</li>
								<li>
									Going back to a saved event no longer turns Excellence and Design back on when your award list does not follow the
									official order. <strong>Final Ranking</strong> then does not show the generic column beside the grade-specific ones.
								</li>
								<li>Moving a team to another judge group keeps that team's notebook progress with the new group.</li>
							</ul>
						</div>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Fixed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									Destroying the Judges' Room no longer reports that the connection closed after the room is already gone. The page leaves
									the room.
								</li>
								<li>
									Removing a judge group while someone still has the room open no longer ends in an internal error when that session
									refreshes its subscriptions.
								</li>
							</ul>
						</div>

						<div>
							<h3 class="mb-3 text-xl font-semibold">Security</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									Starting a room completes a Turnstile check before the room is created. A connection can only join a room that already
									exists. A self-hosted build with the Turnstile keys left blank skips the check.
								</li>
								<li>
									The site is built with SvelteKit 3.4.0, which patches the open-redirect and remote-function form-data vulnerabilities in
									Kit 2.
								</li>
							</ul>
						</div>
					</div>

					<div>
						<h2 class="mb-1 text-2xl font-semibold">2.5.0</h2>
						<p class="mb-4 text-sm text-gray-500">12 November 2026</p>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Added</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									<strong>Teams &amp; Rubrics</strong> shows each team's grade and notebook state. Filter by elementary, middle, or high school,
									by notebook state, and by whether the team has been interviewed. A judge advisor also sees the assigned judge group and can
									filter to one group or to teams that are not assigned.
								</li>
								<li>
									Each team row has a plus to start a blank notebook or interview rubric. A score you already submitted opens that rubric,
									and your own scores are marked <strong>(you)</strong>. On <strong>Notebook Sorting</strong>, your notebook button shows
									the score you submitted and opens that rubric.
								</li>
								<li>
									On a notebook rubric, set the notebook to <strong>Developing</strong> or <strong>Fully Developed</strong>. The control
									shows the official definition and the current total.
								</li>
								<li>
									On <strong>Other Settings</strong>, choose a score step of 0.1, 0.2, 0.5, or 1 for the notebook rubric and the interview
									rubric separately. Scores already saved stay as they are. The step applies the next time a slider moves. Rooms stay on 0.1
									until you change the setting.
								</li>
								<li>
									Ranking and nomination tables list the judges under each group name. In a blended event, elementary, middle, and high
									school teams show <strong>ES</strong>, <strong>MS</strong>, or <strong>HS</strong>. College teams stay unmarked.
								</li>
								<li>
									On <strong>Final Ranking</strong>, mark an award as having no winner without clearing its nominees. A team on a declined
									award can still win a later award. A corner button widens the tab so more columns fit.
								</li>
								<li>
									If the connection gives up, <strong>Retry connection</strong> in the header opens a new connection without leaving the page,
									so an unsaved rubric stays open.
								</li>
							</ul>
						</div>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Changed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>Closing a tab returns to the tab you were using before it, instead of the tab to its left.</li>
								<li>
									Once a room exists, the event setup step numbers open any step. Going back to the Judges' Room asks before discarding
									unsaved setup. Completing setup confirms before it deletes saved awards. Changing the program or grade replaces the award
									list. Rankings and nominations for a removed award are deleted. Notebook and interview rubrics stay.
								</li>
								<li>
									<strong>Event Overview</strong> sits beside <strong>Start</strong>, and <strong>Teams &amp; Rubrics</strong> uses the width
									of the page. Extra notebook and interview scores wrap onto more lines instead of scrolling sideways.
								</li>
								<li>
									<strong>Team Attendance</strong>, <strong>Excellence Award Candidates</strong>, and <strong>Final Ranking</strong> share
									RobotEvents data inside the room, so several judges opening those tabs together are less likely to be told there were too
									many requests. A tab you just opened uses data from the last minute. <strong>Refresh</strong> downloads again when no one else
									is already fetching.
								</li>
							</ul>
						</div>

						<div>
							<h3 class="mb-3 text-xl font-semibold">Fixed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									A team from another grade already sitting on a <strong>Final Ranking</strong> column no longer freezes every reorder.
									Grade is checked when a team enters an award. An <strong>Excellence</strong> column still refuses another team once it has
									a nominee.
								</li>
								<li>A refused access link shows the reason and leaves the room, instead of staying on Offline.</li>
							</ul>
						</div>
					</div>

					<div>
						<h2 class="mb-1 text-2xl font-semibold">2.4.1</h2>
						<p class="mb-4 text-sm text-gray-500">6 November 2026</p>

						<div>
							<h3 class="mb-3 text-xl font-semibold">Fixed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									Dragging teams on <strong>Final Ranking</strong> no longer crashes, shows a team twice, or refuses a drop into an
									<strong>Excellence</strong> column that already has a nominee.
								</li>
							</ul>
						</div>
					</div>

					<div>
						<h2 class="mb-1 text-2xl font-semibold">2.4.0</h2>
						<p class="mb-4 text-sm text-gray-500">5 November 2026</p>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Added</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									On <strong>Final Ranking</strong>, drag a team into the remove area under its column and confirm to take that nomination
									off the award. <strong>Excellence</strong> columns have no remove area.
								</li>
							</ul>
						</div>

						<div>
							<h3 class="mb-3 text-xl font-semibold">Fixed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									A blended event with one <strong>Design</strong> award and two <strong>Excellence</strong> awards, or the reverse, can move
									a team from the single column onto either of the split columns.
								</li>
								<li>
									Moving a team from one award to another updates both lists together. A failed save cannot leave the team on both awards or
									on neither.
								</li>
								<li>The left and right scroll buttons on wide tables now keep every row lined up.</li>
							</ul>
						</div>
					</div>

					<div>
						<h2 class="mb-1 text-2xl font-semibold">2.3.0</h2>
						<p class="mb-4 text-sm text-gray-500">30 August 2026</p>
						<p class="mb-4 leading-relaxed text-gray-700">
							This release follows <strong>Competition Judge Guide 2.0</strong>. New rooms use the 2.0 Engineering Notebook and Team
							Interview forms. Rooms created in 2.2.0 or earlier stay on 1.0 — you cannot change that pin after setup. Joining a 1.0 room
							shows a notice so you can create a new room if you need 2.0.
						</p>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Added</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									<strong>Engineering Notebook rubric 2.0.</strong> Sixteen criteria on a 4-point scale (max <strong>64</strong>). Saved 1.0
									notebooks still open with the scores they already have. The 2.0 form has no Innovate Award notes field.
								</li>
								<li>
									<strong>Team Interview rubric 2.0.</strong> Listen-fors, sample questions, per-criterion notes, and a 0–2 scale (max
									<strong>12</strong>). The public print pages now print the 2.0 blanks.
								</li>
								<li>
									<strong>Phone layouts</strong> for notebook and interview scoring.
								</li>
							</ul>
						</div>

						<div>
							<h3 class="mb-3 text-xl font-semibold">Changed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>Copy now uses the official name <strong>Competition Judge Guide</strong> instead of judging guidelines.</li>
							</ul>
						</div>
					</div>

					<div>
						<h2 class="mb-1 text-2xl font-semibold">2.2.0</h2>
						<p class="mb-4 text-sm text-gray-500">17 August 2026</p>
						<p class="mb-4 leading-relaxed text-gray-700">
							You can run a Judges' Room on a laptop at the venue, without depending on judgesroom.com or a working internet uplink.
						</p>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Added</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									A <strong>standalone server</strong> for local event hosting. Unzip it somewhere writable, double-click Start, open a
									printed LAN URL on the host computer (never <code>localhost</code>), try that URL on a judge's device, then create the
									room and share the same address. No install, port-forwarding, or Cloudflare account. Each zip includes
									<code>LICENSE</code>. Download from
									<a href="https://github.com/Jerrylum/judgesroom.com/releases/latest" class="font-semibold underline hover:text-blue-900"
										>GitHub Releases</a
									>:
									<ul class="mt-2 ml-6 list-disc space-y-1">
										<li><code>judgesroom-standalone-windows-x64.zip</code> — Windows 10/11</li>
										<li><code>judgesroom-standalone-macos-arm64.zip</code> — Apple Silicon Macs (M1 and later)</li>
									</ul>
								</li>
							</ul>
						</div>

						<div>
							<h3 class="mb-3 text-xl font-semibold">Changed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>The README now documents standalone hosting and the production-mode steps for running the web app from source.</li>
								<li>
									The privacy page now states that room IDs and access-control tokens cannot be guessed in practice, and that the 7-day
									interview-photo timer applies on judgesroom.com. If you host the app yourself, photos stay until you destroy the room
									unless you set a retention policy.
								</li>
							</ul>
						</div>
					</div>

					<div>
						<h2 class="mb-1 text-2xl font-semibold">2.1.0</h2>
						<p class="mb-4 text-sm text-gray-500">16 August 2026</p>
						<p class="mb-4 leading-relaxed text-gray-700">
							Judge Advisors can lock a room to personal access links, capture interview photos, and manage judges from a dedicated tab.
							Rooms created in 2.0.0 migrate automatically.
						</p>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Added</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									<strong>Team interview photos.</strong> Judges can capture and review photos from the rubric screens without slowing the
									overview table. Photos are stored privately and served only through authenticated routes. Deleting a photo asks for
									confirmation. Caps: <strong>10</strong> photos per team, <strong>500</strong> per room, <strong>3 MB</strong> after
									compression. On judgesroom.com, leftover photos are deleted after <strong>7 days</strong> even if the room is not destroyed.
								</li>
								<li>
									<strong>Access control</strong> with personal access links. When it is on, each judge and the Judge Advisor joins only with
									their own link. Rotating a link kicks devices that used the old one. Join failures show why the link was denied instead of
									a generic connection error.
								</li>
								<li>
									A <strong>Judges</strong> tab for roster, personal access links, connected devices, and moving teams between judge groups.
									Judge Advisors can download a CSV of access links to distribute — treat those links like passwords.
								</li>
								<li>
									When access control is on, Judge Advisors can <strong>author rubrics</strong> by selecting a judge on the rubric tab. Role
									switching is unavailable in that mode, so this replaces the old “Switch to Judge” dead end.
								</li>
								<li>
									Operational caps (photos, connections per judge link, room lifetime, field lengths) are listed in
									<code>docs/limits.md</code>.
								</li>
								<li>
									A set-up room is retained for a maximum of <strong>90 days</strong> after the last Event Setup save. For rooms created before
									2.1.0, that 90-day period starts the next time the room is opened. Destroy the room at the end of the event; do not rely on
									this timer for confidentiality.
								</li>
							</ul>
						</div>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Changed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									New rooms use shorter 18-character IDs so share and access links stay compact. Existing UUID rooms and printed links still
									work.
								</li>
								<li>Event names can be up to <strong>200</strong> characters.</li>
								<li>
									Leaving the room tells the server, so that device drops off the connected-devices list instead of looking like a kick.
								</li>
								<li>Copy-to-clipboard is hidden outside a secure context (for example HTTP on a LAN), where the browser would block it.</li>
								<li>Rubric columns on the teams list scroll horizontally when a team has many submissions.</li>
							</ul>
						</div>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Fixed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									When adding Design Award nominations, teams already nominated for the paired Excellence Award are treated as ineligible,
									so the same team cannot sit on both lists.
								</li>
							</ul>
						</div>

						<div>
							<h3 class="mb-3 text-xl font-semibold">Security</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									When access control is on, each <strong>judge</strong> access link is limited to <strong>100</strong> live connections. Extra
									browser tabs and devices on the same link count; a 101st connection is refused. Judge Advisor links, and rooms with access
									control off, stay uncapped.
								</li>
								<li>
									Room IDs are validated before join and photo routes. Query and hash are stripped from Google Analytics URLs so room IDs
									are not sent to analytics.
								</li>
								<li>
									Incoming WebSocket messages larger than <strong>1 MB</strong> are rejected. Interview photos stay on HTTP upload, not the WebSocket.
								</li>
								<li>
									After a room is destroyed, that server isolate refuses new work until it is evicted, instead of accepting connections
									against missing data.
								</li>
								<li>
									Auth tokens use a uniform URL-safe alphabet. Judge Advisor tokens are compared in constant time. Photo responses send
									<code>X-Content-Type-Options: nosniff</code>.
								</li>
								<li>
									Drizzle ORM is updated to 0.45.2 to address CVE-2026-39356 (SQL identifier injection in self-hosted and hosted
									deployments).
								</li>
							</ul>
						</div>
					</div>

					<div>
						<h2 class="mb-1 text-2xl font-semibold">2.0.0</h2>
						<p class="mb-4 text-sm text-gray-500">27 June 2026</p>
						<p class="mb-4 leading-relaxed text-gray-700">
							This release follows the GRSF VEX Competition judging guidelines: Design Award, Nominated Awards, and the current Engineering
							Notebook and Team Interview rubrics.
						</p>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Added</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									<strong>Design Award</strong> as a judged award, including Event Setup options for separate Design Awards by grade at blended
									events. Excellence Award winners continue to be selected from Design Award finalists.
								</li>
								<li>
									<strong>Engineering Notebook</strong> and <strong>Team Interview</strong> rubrics updated to the GRSF forms, with section point
									scales and criterion scoring that match the published guidelines.
								</li>
								<li>
									Nomination and ranking flows check award requirements: team interview, grade, and a <strong>Fully Developed</strong>
									notebook where Design, Innovate, and Excellence require it. All notebooks can still be scored; only Fully Developed notebooks
									are eligible for those awards.
								</li>
							</ul>
						</div>

						<div class="mb-6">
							<h3 class="mb-3 text-xl font-semibold">Changed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>
									Copy, privacy policy, and rubric directions refer to the <strong>GRSF</strong> VEX Competition judging guidelines. Event
									import uses <strong>VEX Events</strong> instead of RobotEvents.
								</li>
								<li>
									Volunteer Nominated Awards are now <strong>Nominated Awards</strong>. Sportsmanship and Energy are Nominated Awards only —
									they are no longer judged awards.
								</li>
								<li>The Innovate Award submission form is no longer required for Innovate eligibility.</li>
								<li>
									Judged-award precedence matches the guidelines. VIQRC uses the same order as other programs (Create no longer outranks
									Build).
								</li>
							</ul>
						</div>

						<div>
							<h3 class="mb-3 text-xl font-semibold">Fixed</h3>
							<ul class="ml-4 list-inside list-disc space-y-2 text-gray-700">
								<li>Rubric score totals round and sum so floating-point drift no longer changes a displayed total.</li>
							</ul>
						</div>
					</div>

					<div class="border-t pt-4 text-center text-sm text-gray-500">
						<p>Last updated: December 2026</p>
					</div>
				</div>
			</div>
		</div>
	</div>
</div>

<style lang="postcss">
	@reference 'tailwindcss';

	:global {
		body {
			@apply bg-slate-100;
		}
	}

	code {
		@apply rounded bg-slate-100 px-1 py-0.5 font-mono text-sm;
	}
</style>
