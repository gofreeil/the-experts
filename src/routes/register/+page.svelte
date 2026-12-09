<script lang="ts">
	import PasswordInput from '$lib/components/PasswordInput.svelte';
	import { signIn } from '@auth/sveltekit/client';
	import { enhance } from '$app/forms';
	import { tick } from 'svelte';
	import { useI18n } from '$lib/i18n/context';
	import { cleanEmail as normalizeEmail, EMAIL_RE } from '$lib/fieldLimits';

	let { data, form } = $props();

	const i18n = useI18n();

	// אחרי כישלון שרת (וגם בשליחה בלי JS) השדות חוזרים מהשרת — שום דבר שהוקלד לא נמחק.
	// ערך התחלתי בלבד, וההקלדה אחר כך שייכת למשתמש, ולכן לא $derived
	// svelte-ignore state_referenced_locally
	let name = $state(form?.name ?? '');
	// svelte-ignore state_referenced_locally
	let email = $state(form?.email ?? '');
	let password = $state('');
	let loading = $state(false);
	let oauthLoading = $state<'google' | 'facebook' | null>(null);

	/** שגיאה שנוצרה בדפדפן (שדה חסר, אין רשת). שגיאה מהשרת מגיעה ב-form.error */
	let clientError = $state('');
	let oauthError = $state('');
	/** אישור-מייל פעיל: נרשם, אבל אי אפשר להכניס אותו מיד */
	let confirmEmail = $state('');
	/** נרשם בהצלחה, אבל הכניסה האוטומטית נכשלה */
	let autoLoginFailed = $state(false);

	const shownError = $derived(loading ? '' : clientError || form?.error || '');
	// "האימייל כבר רשום" מקבל כפתורים: היכנסו / שכחתי סיסמה, עם האימייל שהוקלד
	const emailTaken = $derived(!clientError && form?.kind === 'taken');
	const cleanEmail = $derived(normalizeEmail(email));
	const loginHref = $derived(
		`/login?redirect=${encodeURIComponent(data.redirectTo || '/')}${cleanEmail ? `&email=${encodeURIComponent(cleanEmail)}` : ''}`
	);
	const forgotHref = $derived(`/forgot-password${cleanEmail ? `?email=${encodeURIComponent(cleanEmail)}` : ''}`);

	/** גוללים אל ההודעה שליד הכפתור — שגיאה מחוץ למסך נראית כמו "לחצתי ולא קרה כלום" */
	async function showFeedback() {
		await tick();
		document.getElementById('register-feedback')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
	}

	/**
	 * בדיקת שדות משלנו, במקום בועת הדפדפן (required): בדפדפני-פנים של וואטסאפ/טלגרם הבועה
	 * לא מוצגת, והלחיצה נראית כאילו לא עשתה כלום.
	 */
	function checkFields(): { message: string; field: 'email' | 'password' } | null {
		const missing: string[] = [];
		if (!cleanEmail) missing.push(i18n.t('login.email'));
		if (!password) missing.push(i18n.t('login.password'));
		if (missing.length) {
			return { message: `${i18n.t('form.missing')} ${missing.join(', ')}`, field: cleanEmail ? 'password' : 'email' };
		}
		if (!EMAIL_RE.test(cleanEmail)) return { message: i18n.t('register.emailBad'), field: 'email' };
		if (password.length < 6) return { message: i18n.t('register.pwShort'), field: 'password' };
		return null;
	}

	// ב-Auth.js signIn(provider) הוא גם הרשמה וגם התחברות — אין צורך ב-endpoint נפרד.
	// welcome=new מפעיל את מסך "ברוכים המצטרפים", כמו בהרשמה עם אימייל וסיסמה.
	async function oauth(provider: 'google' | 'facebook') {
		oauthLoading = provider;
		oauthError = '';
		try {
			const cbUrl = new URL(data.redirectTo || '/', window.location.origin);
			cbUrl.searchParams.set('welcome', 'new');
			await signIn(provider, { callbackUrl: `${cbUrl.pathname}${cbUrl.search}${cbUrl.hash}` });
		} catch (e) {
			// בלי זה הכפתורים נשארו נעולים (loading) והמשתמש לא ידע למה
			console.warn('register: oauth sign-in failed', provider, e);
			oauthLoading = null;
			oauthError = i18n.t('login.oauthFailed', { provider: provider === 'google' ? 'Google' : 'Facebook' });
		}
	}
</script>

<svelte:head><title>{i18n.t('register.title')}</title></svelte:head>

<div class="min-h-[80vh] flex items-center justify-center px-4 py-12">
	<div class="w-full max-w-md rounded-3xl border border-white/10 bg-[#0f172a] p-8 shadow-2xl">
		<div class="mb-6 text-center">
			<div class="mb-3 text-4xl">🕊️</div>
			<h1 class="text-2xl font-black text-white">{i18n.t('register.title')}</h1>
			<p class="mt-1 text-sm text-gray-400">{i18n.t('register.subtitle')}</p>
		</div>

		{#if confirmEmail}
			<!-- אישור-מייל פעיל: המשתמש נוצר, אבל חייב ללחוץ על הקישור שבמייל לפני הכניסה -->
			<div role="status" class="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-4 text-center text-sm text-emerald-200">
				<p class="mb-1 text-base font-black">{i18n.t('register.confirmTitle')}</p>
				<p class="leading-relaxed">{i18n.t('register.confirmBody', { email: confirmEmail })}</p>
				<a href={loginHref} class="mt-3 inline-block font-bold text-purple-300 underline hover:text-purple-200">{i18n.t('register.existsLogin')}</a>
			</div>
		{:else}
		<!-- novalidate: הבדיקה שלנו (checkFields), לא בועת הדפדפן שלא מוצגת בדפדפני-פנים -->
		<form
			method="POST"
			novalidate
			use:enhance={({ cancel }) => {
				// שליחה כבר בדרך (Enter, לחיצה חוזרת) — לא שולחים שוב
				if (loading) return cancel();
				clientError = '';
				autoLoginFailed = false;
				const problem = checkFields();
				if (problem) {
					clientError = problem.message;
					void showFeedback();
					tick().then(() => document.querySelector<HTMLElement>(`[name="${problem.field}"]`)?.focus({ preventScroll: true }));
					return cancel();
				}
				loading = true;
				return async ({ result, update }) => {
					// נשארים במצב "טוען" רק כשבאמת עוברים דף; בכל מסלול אחר הכפתור חוזר לחיים
					let navigating = false;
					try {
						if (result.type === 'success') {
							const ok = result.data as { confirmRequired?: boolean; email?: string } | undefined;
							if (ok?.confirmRequired) {
								confirmEmail = ok.email ?? cleanEmail;
								return;
							}
							// נרשם ב-Strapi המשותף — מתחברים אוטומטית.
							// welcome=new מפעיל את מסך "ברוכים המצטרפים" עם רשת האתרים.
							const cbUrl = new URL(data.redirectTo || '/', window.location.origin);
							cbUrl.searchParams.set('welcome', 'new');
							const dest = `${cbUrl.pathname}${cbUrl.search}${cbUrl.hash}`;
							const res = await signIn('credentials', { email: cleanEmail, password, redirect: false, callbackUrl: dest });
							if (res?.error) {
								// החשבון נוצר; רק הכניסה האוטומטית נכשלה — לא מתחילים הכול מחדש
								console.warn('register: auto sign-in after register failed', res.code ?? res.error);
								autoLoginFailed = true;
								return;
							}
							navigating = true;
							window.location.href = dest;
							return;
						}
						// תקלת רשת / שרת שלא ענה: לא מרנדרים דף שגיאה (הוא מוחק את מה שמולא)
						if (result.type === 'error') {
							clientError = i18n.t('form.network');
							return;
						}
						await update({ reset: false });
					} catch (e) {
						console.warn('register: submit handling failed', e);
						clientError = i18n.t('form.network');
					} finally {
						if (!navigating) {
							loading = false;
							if (clientError || autoLoginFailed || result.type === 'failure') void showFeedback();
						}
					}
				};
			}}
			class="space-y-4"
		>
			<input name="name" bind:value={name} maxlength="60" autocomplete="name" placeholder={i18n.t('register.fullName')}
				class="w-full rounded-xl border border-white/10 bg-[#1e293b] px-4 py-3 text-white placeholder-gray-500 focus:border-purple-500 focus:outline-none" />
			<input name="email" type="email" required bind:value={email} maxlength="254" inputmode="email" autocapitalize="none" spellcheck="false" placeholder={i18n.t('login.email')} autocomplete="email"
				class="w-full rounded-xl border border-white/10 bg-[#1e293b] px-4 py-3 text-white placeholder-gray-500 focus:border-purple-500 focus:outline-none" />
			<PasswordInput name="password" required bind:value={password} maxlength={128} placeholder={i18n.t('register.passwordPh')} autocomplete="new-password"
				class="w-full rounded-xl border border-white/10 bg-[#1e293b] px-4 py-3 text-white placeholder-gray-500 focus:border-purple-500 focus:outline-none" />

			<!-- המשוב ליד הכפתור, בטווח הראייה: שגיאה בראש הכרטיס נשארה מחוץ למסך -->
			{#if shownError || autoLoginFailed}
				<div id="register-feedback" role="alert" class="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-center text-sm text-red-300">
					<p>{autoLoginFailed ? i18n.t('register.autoLoginFailed') : shownError}</p>
					{#if emailTaken || autoLoginFailed}
						<div class="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 font-bold">
							<a href={loginHref} class="text-purple-300 underline hover:text-purple-200">{i18n.t('register.existsLogin')}</a>
							{#if emailTaken}<a href={forgotHref} class="text-purple-300 underline hover:text-purple-200">{i18n.t('register.existsForgot')}</a>{/if}
						</div>
					{/if}
				</div>
			{/if}

			<button type="submit" disabled={loading}
				class="w-full rounded-2xl bg-gradient-to-r from-blue-600 to-purple-600 px-4 py-3.5 font-bold text-white transition hover:from-blue-500 hover:to-purple-500 disabled:opacity-60">
				{loading ? i18n.t('register.submitting') : i18n.t('register.title')}
			</button>
		</form>
		{/if}

		{#if oauthError}
			<p role="alert" class="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-center text-sm text-red-300">{oauthError}</p>
		{/if}

		{#if data.oauth?.google || data.oauth?.facebook}
		<div class="my-5 flex items-center gap-3">
			<div class="h-px flex-1 bg-white/10"></div>
			<span class="text-xs text-gray-500">{i18n.t('login.or')}</span>
			<div class="h-px flex-1 bg-white/10"></div>
		</div>
		{/if}

		{#if data.oauth?.google}
		<button
			type="button"
			onclick={() => oauth('google')}
			disabled={loading || oauthLoading !== null}
			class="mb-3 flex w-full items-center justify-center gap-3 rounded-2xl bg-white px-4 py-3 font-bold text-gray-900 transition hover:bg-gray-50 disabled:opacity-60"
		>
			<svg class="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
				<path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
				<path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
				<path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
				<path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
			</svg>
			{i18n.t('login.withGoogle')}
		</button>
		{/if}
		{#if data.oauth?.facebook}
		<button
			type="button"
			onclick={() => oauth('facebook')}
			disabled={loading || oauthLoading !== null}
			class="flex w-full items-center justify-center gap-3 rounded-2xl bg-[#1877F2] px-4 py-3 font-bold text-white transition hover:bg-[#166FE5] disabled:opacity-60"
		>
			<svg class="h-5 w-5" fill="white" viewBox="0 0 24 24" aria-hidden="true">
				<path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
			</svg>
			{i18n.t('login.withFacebook')}
		</button>
		{/if}

		<p class="mt-6 text-center text-sm text-gray-400">
			{i18n.t('register.haveAccount')}
			<a href="/login?redirect={encodeURIComponent(data.redirectTo || '/')}" class="font-bold text-purple-400 hover:text-purple-300">{i18n.t('register.login')}</a>
		</p>
	</div>
</div>
