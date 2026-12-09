<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { tick } from 'svelte';
	import { useI18n } from '$lib/i18n/context';
	import { cleanEmail, EMAIL_RE } from '$lib/fieldLimits';

	let { data, form } = $props();

	const i18n = useI18n();

	// ערך התחלתי (כתובת מהקישור, או מה שהוקלד לפני כישלון בשליחה בלי JS); ההקלדה אחר כך שייכת למשתמש
	// svelte-ignore state_referenced_locally
	let email = $state(form?.email || data.email || '');
	let loading = $state(false);
	/** שגיאה שנוצרה בדפדפן (שדה ריק, אין רשת). שגיאה מהשרת מגיעה ב-form.error */
	let clientError = $state('');
	const shownError = $derived(loading ? '' : clientError || form?.error || '');

	/** גוללים אל ההודעה שליד הכפתור — הודעה מחוץ למסך נראית כמו "לחצתי ולא קרה כלום" */
	async function showFeedback() {
		await tick();
		document.getElementById('forgot-feedback')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
	}

	/** בדיקה משלנו, לא בועת הדפדפן (required): בדפדפני-פנים של וואטסאפ/טלגרם היא לא מוצגת */
	function emailProblem(): string {
		const mail = cleanEmail(email);
		if (!mail) return `${i18n.t('form.missing')} ${i18n.t('forgot.yourEmail')}`;
		return EMAIL_RE.test(mail) ? '' : i18n.t('forgot.invalidEmail');
	}

	/** validate=false בטופס "שלחו שוב": הכתובת כבר נשלחה ואושרה */
	const submit =
		(validate: boolean): SubmitFunction =>
		({ cancel }) => {
			// שליחה כבר בדרך (Enter, לחיצה חוזרת) — לא שולחים שוב
			if (loading) return cancel();
			clientError = '';
			const problem = validate ? emailProblem() : '';
			if (problem) {
				clientError = problem;
				void showFeedback();
				tick().then(() => document.getElementById('forgot-email')?.focus({ preventScroll: true }));
				return cancel();
			}
			loading = true;
			return async ({ result, update }) => {
				try {
					// תקלת רשת: לא מרנדרים דף שגיאה (הוא מוחק את מה שהוקלד)
					if (result.type === 'error') clientError = i18n.t('form.network');
					else await update({ reset: false });
				} catch (e) {
					console.warn('forgot-password: submit handling failed', e);
					clientError = i18n.t('form.network');
				} finally {
					loading = false;
					if (clientError || result.type === 'failure') void showFeedback();
				}
			};
		};
	// בפועל השרת מגביל לשליחה אחת ל-45 שניות לכתובת; מעט מעל כדי שהלחיצה החוזרת תמיד תשלח.
	const COOLDOWN = 50;
	let cooldown = $state(0);

	// נשאר במסך "נשלח" גם כששליחה חוזרת נכשלת (השגיאה מוצגת שם)
	let sentTo = $state('');
	const sent = $derived(!!sentTo);

	// כל שליחה מוצלחת (form.at חדש) מאפסת את הספירה לאחור של "שלח שוב".
	$effect(() => {
		if (!form?.sent) return;
		sentTo = form.email;
		cooldown = COOLDOWN;
		const timer = setInterval(() => {
			cooldown -= 1;
			if (cooldown <= 0) clearInterval(timer);
		}, 1000);
		return () => clearInterval(timer);
	});

	/** קיצור "פתח את תיבת המייל" לספקים נפוצים, לפי הדומיין של הכתובת. */
	const MAIL_APPS: Record<string, ['walla' | string, string]> = {
		'gmail.com': ['Gmail', 'https://mail.google.com/'],
		'googlemail.com': ['Gmail', 'https://mail.google.com/'],
		'outlook.com': ['Outlook', 'https://outlook.live.com/mail/'],
		'hotmail.com': ['Outlook', 'https://outlook.live.com/mail/'],
		'live.com': ['Outlook', 'https://outlook.live.com/mail/'],
		'yahoo.com': ['Yahoo Mail', 'https://mail.yahoo.com/'],
		'walla.co.il': ['walla', 'https://mail.walla.co.il/'],
		'walla.com': ['walla', 'https://mail.walla.co.il/']
	};
	const mailApp = $derived.by(() => {
		const hit = MAIL_APPS[(sentTo.split('@')[1] || '').toLowerCase()];
		return hit ? ([hit[0] === 'walla' ? i18n.t('forgot.walla') : hit[0], hit[1]] as [string, string]) : null;
	});
</script>

<svelte:head>
	<title>{i18n.t('forgot.pageTitle')} | {i18n.t('site.name')}</title>
	<meta name="robots" content="noindex, follow" />
</svelte:head>

<div class="flex min-h-[70vh] items-center justify-center px-4 py-12">
	<div class="w-full max-w-md">
		<div class="rounded-3xl border border-white/10 bg-[#0f172a] p-8 text-start shadow-2xl">
			{#if sent}
				<div class="mb-5 text-center">
					<div class="mb-3 text-5xl">📬</div>
					<h1 class="text-2xl font-black text-white">{i18n.t('forgot.sentTitle')}</h1>
				</div>

				<p class="mb-5 text-center text-sm leading-relaxed text-gray-300">
					{i18n.t('forgot.sentA')} <strong class="break-all text-amber-200" dir="ltr">{sentTo}</strong> {i18n.t('forgot.sentB')}
				</p>

				{#if mailApp}
					<a
						href={mailApp[1]}
						target="_blank"
						rel="noopener noreferrer"
						class="mb-4 block w-full rounded-2xl bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 px-4 py-3.5 text-center font-bold text-white transition"
					>
						{i18n.t('forgot.openMail', { app: mailApp[0] })}
					</a>
				{/if}

				<ul class="mb-5 list-disc space-y-1 rounded-xl bg-white/5 py-3 ps-8 pe-4 text-xs leading-relaxed text-gray-400">
					<li>{i18n.t('forgot.tip1')}</li>
					<li>{@html i18n.t('forgot.tip2')}</li>
					<li>{i18n.t('forgot.tip3')}</li>
				</ul>

				<form method="POST" action="?/send" use:enhance={submit(false)}>
					<input type="hidden" name="email" value={sentTo} />
					<button
						type="submit"
						disabled={loading || cooldown > 0}
						class="w-full rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-sm font-bold text-gray-200 transition hover:bg-white/10 disabled:cursor-default disabled:text-gray-500 disabled:hover:bg-white/5"
					>
						{#if loading}{i18n.t('forgot.sending')}{:else if cooldown > 0}{i18n.t('forgot.resendIn', { n: cooldown })}{:else}{i18n.t('forgot.resend')}{/if}
					</button>
				</form>

				{#if shownError}
					<div id="forgot-feedback" role="alert" class="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-center text-sm text-red-400">
						{shownError}
					</div>
				{/if}

				<p class="mt-5 text-center text-sm text-gray-400">
					{i18n.t('forgot.wrongAddr')}
					<a href="/forgot-password?email={encodeURIComponent(sentTo)}" data-sveltekit-reload class="font-bold text-purple-400 hover:text-purple-300">{i18n.t('forgot.retype')}</a>
				</p>
			{:else}
				<div class="mb-6 text-center">
					<div class="mb-3 text-5xl">🔑</div>
					<h1 class="text-2xl font-black text-white">{i18n.t('forgot.askTitle')}</h1>
					<p class="mt-2 text-sm leading-relaxed text-gray-400">
						{i18n.t('forgot.askBody')}
					</p>
				</div>

				<!-- novalidate: הבדיקה שלנו (emailProblem) מציגה את ההודעה ליד הכפתור; בועת ה-required
				     של הדפדפן לא מוצגת בדפדפני-פנים של וואטסאפ/טלגרם -->
				<form method="POST" action="?/send" novalidate class="space-y-4" use:enhance={submit(true)}>
					<label class="block">
						<span class="mb-1.5 block text-sm text-gray-300">{i18n.t('forgot.yourEmail')}</span>
						<!-- svelte-ignore a11y_autofocus -->
						<input
							id="forgot-email"
							type="email"
							name="email"
							bind:value={email}
							placeholder="name@example.com"
							autocomplete="email"
							inputmode="email"
							autocapitalize="none"
							spellcheck="false"
							maxlength="254"
							dir="ltr"
							autofocus
							required
							class="w-full rounded-xl border border-white/10 bg-[#1e293b] px-4 py-3 text-left text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
						/>
					</label>

					{#if shownError}
						<div id="forgot-feedback" role="alert" class="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-center text-sm text-red-400">
							{shownError}
						</div>
					{/if}

					<button
						type="submit"
						disabled={loading}
						class="w-full rounded-2xl bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 px-4 py-3.5 font-bold text-white transition disabled:cursor-wait disabled:opacity-60"
					>
						{loading ? i18n.t('forgot.sending') : i18n.t('forgot.sendLink')}
					</button>
				</form>

				<p class="mt-5 text-center text-sm"><a href="/login" class="text-purple-400 hover:text-purple-300">{i18n.t('forgot.backToLogin')}</a></p>
			{/if}
		</div>

		<div class="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 text-center text-sm leading-relaxed text-gray-400">
			<strong class="text-gray-200">{i18n.t('forgot.oauthQ')}</strong>
			{i18n.t('forgot.oauthBody')}
			<a href="/login" class="font-bold text-purple-400 hover:text-purple-300">{i18n.t('forgot.oauthLink')}</a>.
		</div>
	</div>
</div>
