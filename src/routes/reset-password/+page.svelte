<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { tick } from 'svelte';
	import { useI18n } from '$lib/i18n/context';

	let { data, form } = $props();

	const i18n = useI18n();

	let password = $state('');
	let confirm = $state('');
	let show = $state(false);
	let loading = $state(false);
	/** שגיאה שנוצרה בדפדפן (סיסמה קצרה, לא זהות, אין רשת). שגיאה מהשרת מגיעה ב-form.error */
	let clientError = $state('');
	const shownError = $derived(loading ? '' : clientError || form?.error || '');

	/** גוללים אל ההודעה שליד הכפתור — הודעה מחוץ למסך נראית כמו "לחצתי ולא קרה כלום" */
	async function showFeedback() {
		await tick();
		document.getElementById('reset-feedback')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
	}

	/**
	 * בדיקה משלנו במקום כפתור כבוי: כפתור שנעול בלי הסבר נראה כמו "לחצתי ולא קרה כלום",
	 * ובדפדפני-פנים של וואטסאפ/טלגרם גם בועת ה-required/minlength לא מוצגת.
	 */
	function problem(): { message: string; field: 'reset-password' | 'reset-confirm' } | null {
		if (password.length < 6) return { message: i18n.t('reset.short'), field: 'reset-password' };
		if (!confirm) return { message: `${i18n.t('form.missing')} ${i18n.t('reset.confirm')}`, field: 'reset-confirm' };
		if (password !== confirm) return { message: i18n.t('reset.nomatch'), field: 'reset-confirm' };
		return null;
	}

	const submit: SubmitFunction = ({ cancel }) => {
		// שליחה כבר בדרך (Enter, לחיצה חוזרת) — לא שולחים שוב
		if (loading) return cancel();
		clientError = '';
		const bad = problem();
		if (bad) {
			clientError = bad.message;
			void showFeedback();
			tick().then(() => document.getElementById(bad.field)?.focus({ preventScroll: true }));
			return cancel();
		}
		loading = true;
		return async ({ result, update }) => {
			try {
				// תקלת רשת: לא מרנדרים דף שגיאה (הוא מוחק את הסיסמה שהוקלדה)
				if (result.type === 'error') clientError = i18n.t('form.network');
				else await update({ reset: false });
			} catch (e) {
				console.warn('reset-password: submit handling failed', e);
				clientError = i18n.t('form.network');
			} finally {
				loading = false;
				if (clientError || result.type === 'failure') void showFeedback();
			}
		};
	};

	// מד חוזק פשוט: אורך + גיוון. לא חוסם דבר (המינימום היחיד הוא 6 תווים) - רק מכוון לסיסמה טובה יותר.
	const strength = $derived.by(() => {
		if (!password) return 0;
		let s = 0;
		if (password.length >= 6) s++;
		if (password.length >= 10) s++;
		if (/[a-zא-ת]/i.test(password) && /\d/.test(password)) s++;
		if (/[^a-zA-Z0-9א-ת]/.test(password) || (/[A-Z]/.test(password) && /[a-z]/.test(password))) s++;
		return Math.min(s, 4);
	});
	const LABELS = $derived(['', i18n.t('reset.strength1'), i18n.t('reset.strength2'), i18n.t('reset.strength3'), i18n.t('reset.strength4')]);
	const BAR = ['bg-white/10', 'bg-red-500', 'bg-amber-500', 'bg-lime-500', 'bg-green-500'];
	const mismatch = $derived(confirm.length > 0 && password !== confirm);
	const invalidLink = $derived(!data.code || !!form?.expired);
</script>

<svelte:head>
	<title>{i18n.t('reset.pageTitle')} | {i18n.t('site.name')}</title>
	<meta name="robots" content="noindex, follow" />
</svelte:head>

<div class="flex min-h-[70vh] items-center justify-center px-4 py-12">
	<div class="w-full max-w-md rounded-3xl border border-white/10 bg-[#0f172a] p-8 text-start shadow-2xl">
		{#if invalidLink}
			<div class="mb-5 text-center">
				<div class="mb-3 text-5xl">⏳</div>
				<h1 class="text-2xl font-black text-white">{i18n.t('reset.invalidTitle')}</h1>
			</div>
			<p class="mb-6 text-center text-sm leading-relaxed text-gray-300">
				{form?.error || i18n.t('reset.missing')}
				{i18n.t('reset.invalidBody')}
			</p>
			<a href="/forgot-password" class="block w-full rounded-2xl bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 px-4 py-3.5 text-center font-bold text-white transition">
				{i18n.t('reset.newLink')}
			</a>
			<p class="mt-5 text-center text-sm"><a href="/login" class="text-purple-400 hover:text-purple-300">{i18n.t('forgot.backToLogin')}</a></p>
		{:else}
			<div class="mb-6 text-center">
				<div class="mb-3 text-5xl">🔒</div>
				<h1 class="text-2xl font-black text-white">{i18n.t('reset.pageTitle')}</h1>
				<p class="mt-2 text-sm leading-relaxed text-gray-400">{i18n.t('reset.chooseBody')}</p>
			</div>

			<!-- novalidate: הבדיקה שלנו (problem) מציגה את ההודעה ליד הכפתור -->
			<form method="POST" novalidate class="space-y-4" use:enhance={submit}>
				<input type="hidden" name="code" value={data.code} />

				<label class="block">
					<span class="mb-1.5 block text-sm text-gray-300">{i18n.t('reset.newPw')}</span>
					<span class="relative block">
						<!-- svelte-ignore a11y_autofocus -->
						<input
							id="reset-password"
							type={show ? 'text' : 'password'}
							name="password"
							bind:value={password}
							autocomplete="new-password"
							minlength="6"
							maxlength="128"
							placeholder={i18n.t('reset.atLeast6')}
							autofocus
							required
							class="w-full rounded-xl border border-white/10 bg-[#1e293b] py-3 ps-4 pe-16 text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
						/>
						<button
							type="button"
							onclick={() => (show = !show)}
							aria-pressed={show}
							class="absolute top-1/2 end-2 -translate-y-1/2 rounded-lg bg-white/10 px-2.5 py-1 text-xs text-gray-200 hover:bg-white/20"
						>
							{show ? i18n.t('reset.hide') : i18n.t('reset.show')}
						</button>
					</span>
				</label>

				{#if password}
					<div class="-mt-1 flex items-center gap-3" aria-live="polite">
						<div class="flex flex-1 gap-1">
							{#each [1, 2, 3, 4] as n}
								<i class="h-1.5 flex-1 rounded-full transition-colors {strength >= n ? BAR[strength] : 'bg-white/10'}"></i>
							{/each}
						</div>
						<span class="min-w-12 text-xs text-gray-400">{LABELS[strength]}</span>
					</div>
				{/if}

				<label class="block">
					<span class="mb-1.5 block text-sm text-gray-300">{i18n.t('reset.confirm')}</span>
					<input
						id="reset-confirm"
						type={show ? 'text' : 'password'}
						name="confirm"
						bind:value={confirm}
						autocomplete="new-password"
						maxlength="128"
						placeholder={i18n.t('reset.samePw')}
						required
						class="w-full rounded-xl border border-white/10 bg-[#1e293b] px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
					/>
				</label>
				{#if mismatch}<p role="alert" class="-mt-2 text-sm text-red-400">{i18n.t('reset.mismatch')}</p>{/if}

				<!-- ההודעה ליד הכפתור (וגוללים אליה); הכפתור לא כבוי — לחיצה עליו תמיד מסבירה מה חסר -->
				{#if shownError}
					<div id="reset-feedback" role="alert" class="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-center text-sm text-red-400">
						{shownError}
					</div>
				{/if}

				<button
					type="submit"
					disabled={loading}
					class="w-full rounded-2xl bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 px-4 py-3.5 font-bold text-white transition disabled:cursor-wait disabled:opacity-60"
				>
					{loading ? i18n.t('reset.saving') : i18n.t('reset.save')}
				</button>
			</form>
		{/if}
	</div>
</div>
