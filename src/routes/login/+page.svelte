<script lang="ts">
	import FirstTimeTip from '$lib/components/FirstTimeTip.svelte';
	import PasswordInput from '$lib/components/PasswordInput.svelte';
	import { signIn } from '@auth/sveltekit/client';
	import { tick } from 'svelte';
	import { useI18n } from '$lib/i18n/context';
	import type { MessageKey } from '$lib/i18n/translate';
	import { cleanEmail, EMAIL_RE } from '$lib/fieldLimits';

	let { data } = $props();

	const i18n = useI18n();

	// ערך התחלתי בלבד (כתובת שהגיעה מהקישור, למשל מ"האימייל כבר רשום"); ההקלדה אחר כך שייכת למשתמש
	// svelte-ignore state_referenced_locally
	let email = $state(data.email ?? '');
	let password = $state('');
	let loading = $state<'google' | 'facebook' | 'credentials' | 'sso' | null>(null);
	let err = $state<string | null>(null);
	/** "אימייל או סיסמה שגויים" מקבל רמזים (Google/שכחתי סיסמה); כל סיבה אחרת מסבירה את עצמה */
	let showHints = $state(false);
	let oauthErr = $state('');

	/** סיבות כניסה שנכשלה שהשרת מסר (ראו LoginFailed ב-auth.ts) → ההודעה למשתמש */
	const CODE_MSG: Record<string, MessageKey> = {
		unconfirmed: 'login.errUnconfirmed',
		blocked: 'login.errBlocked',
		rate: 'login.errRate',
		server: 'login.errServer'
	};
	// כישלון שהגיע בכתובת (אחרי הפניה): מסבירים את הסיבה אם ידועה, אחרת הודעה כללית
	const urlErrorMsg = $derived(
		data.error ? i18n.t(CODE_MSG[data.code ?? ''] ?? 'login.genericError') : ''
	);

	// האימייל שהוקלד נשלח לדף השחזור - לא צריך להקליד אותו פעמיים.
	// כפתור וואטסאפ לאדמין הרשת - למי שנתקע עם הסיסמה/הכניסה
	const waHref = $derived(`https://wa.me/${data.supportWa}?text=${encodeURIComponent(i18n.t('login.helpWaMsg'))}`);
	const forgotHref = $derived(
		email.includes('@') ? `/forgot-password?email=${encodeURIComponent(email.trim())}` : '/forgot-password'
	);

	// מוסיף welcome=back ליעד — מפעיל את מסך "ברוכים השבים" אחרי ההתחברות
	function withWelcome(dest: string): string {
		try {
			const u = new URL(dest, window.location.origin);
			u.searchParams.set('welcome', 'back');
			return `${u.pathname}${u.search}${u.hash}`;
		} catch {
			return '/?welcome=back';
		}
	}

	async function oauth(provider: 'google' | 'facebook') {
		loading = provider;
		oauthErr = '';
		try {
			await signIn(provider, { callbackUrl: withWelcome(data.redirectTo || '/') });
		} catch (e) {
			// בלי זה כל הכפתורים נשארו נעולים (loading) והמשתמש לא ידע למה
			console.warn('login: oauth sign-in failed', provider, e);
			loading = null;
			oauthErr = i18n.t('login.oauthFailed', { provider: provider === 'google' ? 'Google' : 'Facebook' });
		}
	}

	/** גוללים אל ההודעה שליד הכפתור — הודעה מחוץ למסך נראית כמו "לחצתי ולא קרה כלום" */
	async function showFeedback() {
		await tick();
		document.getElementById('login-feedback')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
	}

	async function credentials(e: Event) {
		e.preventDefault();
		if (loading) return;
		err = null;
		showHints = false;
		// הדבקה מוואטסאפ מביאה רווחים ותווי כיווניות בלתי נראים; אימייל לא מכיל רווחים
		const mail = cleanEmail(email);
		// בדיקה שלנו, לא בועת הדפדפן (required): בדפדפני-פנים של וואטסאפ/טלגרם היא לא מוצגת
		const missing = [!mail && i18n.t('login.email'), !password && i18n.t('login.password')].filter(Boolean);
		if (missing.length || !EMAIL_RE.test(mail)) {
			err = missing.length ? `${i18n.t('form.missing')} ${missing.join(', ')}` : i18n.t('login.emailInvalid');
			void showFeedback();
			const focusId = !mail || !EMAIL_RE.test(mail) ? 'login-email' : 'login-password';
			tick().then(() => document.getElementById(focusId)?.focus({ preventScroll: true }));
			return;
		}
		loading = 'credentials';
		let navigating = false;
		try {
			const res = await signIn('credentials', {
				email: mail,
				password,
				redirect: false,
				callbackUrl: data.redirectTo || '/'
			});
			if (res?.error) {
				const msg = CODE_MSG[res.code ?? ''];
				// סיסמה שגויה מקבלת רמזים; כל סיבה אחרת (לא אושר, חסום, שרת) מסבירה מה לעשות
				err = i18n.t(msg ?? 'login.badCreds');
				showHints = !msg;
			} else {
				navigating = true;
				window.location.href = withWelcome(data.redirectTo || '/');
			}
		} catch (e) {
			// תקלת רשת: בלי try הכפתור נשאר תקוע על "מתחבר..." ולא הוצגה שום הודעה
			console.warn('login: sign-in request failed', e);
			err = i18n.t('form.network');
		} finally {
			if (!navigating) {
				loading = null;
				if (err) void showFeedback();
			}
		}
	}

	// SSO: מפנים לקהילת "יוצאים לחירות", היא קובעת את העוגייה המשותפת gofreeil-auth
	// על .gofreeil.com ומחזירה ל-callback שמקים סשן דרך ספק gofreeil-sso.
	// מי שאין לו חשבון בקהילה לא מוחזר לכאן עם שגיאה: אתר הקהילה מציע לו שם
	// כניסה בלחיצה (Google/Facebook) ומחזיר אותו לכאן כבר מחובר.
	function communitySSO() {
		loading = 'sso';
		const callback = `${window.location.origin}/auth/community-callback?returnTo=${encodeURIComponent(data.redirectTo || '/')}`;
		window.location.href = `https://community.gofreeil.com/sso?callback=${encodeURIComponent(callback)}`;
	}

	// זוהה מראש לפי העוגייה המשותפת: אין צורך לעבור דרך אתר הקהילה, ה-callback
	// המקומי מקים סשן ישירות מהעוגייה.
	function continueAsCommunityUser() {
		loading = 'sso';
		window.location.href = `/auth/community-callback?returnTo=${encodeURIComponent(data.redirectTo || '/')}`;
	}
</script>

<svelte:head><title>{i18n.t('login.title')}</title></svelte:head>

<div class="min-h-[80vh] flex items-center justify-center px-4 py-12">
	<div class="w-full max-w-md rounded-3xl border border-white/10 bg-[#0f172a] p-8 shadow-2xl">
		<div class="mb-6 text-center">
			<div class="mb-3 text-4xl">🕊️</div>
			<h1 class="text-2xl font-black text-white">{i18n.t('login.title')}</h1>
			<p class="mt-1 text-sm text-gray-400">{i18n.t('login.subtitle')}</p>
		</div>

		<!-- כישלון שהגיע בכתובת (אחרי הפניה) או כישלון Google/Facebook: למעלה, ליד הכפתורים שלהם.
		     כישלון של אימייל וסיסמה מוצג ליד כפתור "התחבר" (login-feedback) ולא כאן — הוא היה מחוץ למסך -->
		{#if urlErrorMsg || oauthErr}
			<div role="alert" class="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-center text-sm text-red-400">
				{oauthErr || urlErrorMsg}
			</div>
		{/if}

		{#if data.ssoName}
			<!-- זוהה מראש דרך יוצאים לחירות (עוגייה משותפת חיה) -->
			<button
				type="button"
				onclick={continueAsCommunityUser}
				disabled={loading !== null}
				class="mb-2 flex w-full items-center justify-center gap-2 rounded-2xl login-grad px-4 py-3.5 font-bold text-white transition hover:brightness-110 disabled:opacity-60"
			>
				{#if loading === 'sso'}
					<span class="h-5 w-5 flex-shrink-0 animate-spin rounded-full border-2 border-white/40 border-t-white"></span>
				{:else}
					<span class="text-xl">🕊️</span>
				{/if}
				<span>{i18n.t('login.continueAs', { name: data.ssoName })}</span>
			</button>
		<p class="mb-5 text-center text-xs leading-relaxed text-gray-500">
			{i18n.t('login.recognized')}
		</p>

		<div class="mb-5 flex items-center gap-3">
			<div class="h-px flex-1 bg-white/10"></div>
			<span class="text-xs text-gray-500">{i18n.t('login.or')}</span>
				<div class="h-px flex-1 bg-white/10"></div>
			</div>
		{/if}

		<!-- משתמש חדש: בועה עם יד שמצביעה על כפתור Google — הכניסה היא גם ההרשמה -->
		{#if !data.ssoName && (data.oauth?.google || data.oauth?.facebook)}
			<FirstTimeTip text={i18n.t('login.newUser')} />
		{/if}

		{#if data.oauth?.google}
		<button
			type="button"
			onclick={() => oauth('google')}
			disabled={loading !== null}
			class="mb-3 flex w-full items-center justify-center gap-3 rounded-2xl bg-white px-4 py-3 font-bold text-gray-900 transition hover:bg-gray-50 disabled:opacity-60"
		>
			{#if loading === 'google'}
				<span class="h-5 w-5 animate-spin rounded-full border-2 border-gray-300 border-t-gray-800"></span>
			{:else}
				<svg class="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
					<path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
					<path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
					<path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
					<path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
				</svg>
			{/if}
			{i18n.t('login.withGoogle')}
		</button>
		{/if}
		{#if data.oauth?.facebook}
		<button
			type="button"
			onclick={() => oauth('facebook')}
			disabled={loading !== null}
			class="mb-3 flex w-full items-center justify-center gap-3 rounded-2xl bg-[#1877F2] px-4 py-3 font-bold text-white transition hover:bg-[#166FE5] disabled:opacity-60"
		>
			{#if loading === 'facebook'}
				<span class="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white"></span>
			{:else}
				<svg class="h-5 w-5" fill="white" viewBox="0 0 24 24" aria-hidden="true">
					<path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
				</svg>
			{/if}
			{i18n.t('login.withFacebook')}
		</button>
		{/if}

		{#if !data.ssoName}
			<!-- יוצאים לחירות (SSO) - אפשרות משנית למי שכבר יש לו חשבון באתר הקהילה.
			     חברי קבוצות הווצאפ בלי חשבון: הכפתור לא נכשל, אתר הקהילה מציע להם
			     כניסה עם Google/Facebook ומחזיר אותם לכאן מחוברים. -->
			<button
				type="button"
				onclick={communitySSO}
				disabled={loading !== null}
				class="mb-2 flex w-full items-center justify-center gap-2 rounded-2xl border border-purple-400/40 bg-purple-500/10 px-4 py-3 text-sm font-bold text-purple-100 transition hover:border-purple-400/60 hover:bg-purple-500/20 disabled:opacity-60"
			>
				{#if loading === 'sso'}
					<span class="h-4 w-4 flex-shrink-0 animate-spin rounded-full border-2 border-white/40 border-t-white"></span>
				{:else}
					<span class="text-lg">🕊️</span>
				{/if}
				<span>{i18n.t('login.sso')}</span>
			</button>
			<p class="mb-5 text-center text-xs leading-relaxed text-gray-500">
				{i18n.t('login.ssoNote')}
			</p>
		{/if}

		<div class="mb-5 flex items-center gap-3">
			<div class="h-px flex-1 bg-white/10"></div>
			<span class="text-xs text-gray-500">{i18n.t('login.or')}</span>
			<div class="h-px flex-1 bg-white/10"></div>
		</div>

		<!-- novalidate: הבדיקה שלנו (credentials) מציגה את ההודעה ליד הכפתור; בועת ה-required של הדפדפן
		     לא מוצגת בדפדפני-פנים של וואטסאפ/טלגרם ("לחצתי ולא קרה כלום") -->
		<form onsubmit={credentials} novalidate class="space-y-4">
			<input
				id="login-email"
				type="email"
				required
				bind:value={email}
				placeholder={i18n.t('login.email')}
				autocomplete="email"
				inputmode="email"
				autocapitalize="none"
				spellcheck="false"
				maxlength="254"
				class="w-full rounded-xl border border-white/10 bg-[#1e293b] px-4 py-3 text-white placeholder-gray-500 focus:border-purple-500 focus:outline-none"
			/>
			<PasswordInput
				id="login-password"
				required
				bind:value={password}
				placeholder={i18n.t('login.password')}
				autocomplete="current-password"
				class="w-full rounded-xl border border-white/10 bg-[#1e293b] px-4 py-3 text-white placeholder-gray-500 focus:border-purple-500 focus:outline-none"
			/>
			<div class="-mt-2 text-end">
				<a href={forgotHref} class="text-sm text-purple-400 hover:text-purple-300">{i18n.t('login.forgot')}</a>
				<a href={waHref} target="_blank" rel="noopener noreferrer" class="ms-3 text-sm text-emerald-400 hover:text-emerald-300">{i18n.t('login.helpWa')}</a>
			</div>
			<!-- ההודעה ליד הכפתור שנלחץ (גוללים אליה) — לא בראש הדף, מחוץ למסך -->
			{#if err}
				<div id="login-feedback" role="alert" class="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-center text-sm text-red-400">
					{err}
					{#if showHints}
						<ul class="mt-2 list-disc space-y-1 ps-5 text-start text-xs leading-relaxed text-gray-300">
							<li>{@html i18n.t('login.hintOauth')}</li>
							<li>{i18n.t('login.hintForgot')} <a href={forgotHref} class="font-bold text-purple-300 underline">{i18n.t('login.hintForgotLink')}</a></li>
						</ul>
					{/if}
				</div>
			{/if}
			<button
				type="submit"
				disabled={loading === 'credentials'}
				class="w-full rounded-2xl bg-gradient-to-r from-blue-600 to-purple-600 px-4 py-3.5 font-bold text-white transition hover:from-blue-500 hover:to-purple-500 disabled:opacity-60"
			>
				{loading === 'credentials' ? i18n.t('login.submitting') : i18n.t('login.submit')}
			</button>
		</form>

		<p class="mt-6 text-center text-sm text-gray-400">
			{i18n.t('login.noAccount')}
			<a href="/register?redirect={encodeURIComponent(data.redirectTo || '/')}" class="font-bold text-purple-400 hover:text-purple-300">{i18n.t('login.register')}</a>
		</p>
	</div>
</div>
