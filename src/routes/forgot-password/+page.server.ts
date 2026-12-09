import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requestPasswordReset, RecoveryError } from '$lib/server/recovery';
import { createTranslator } from '$lib/i18n/translate';
import { cleanEmail, EMAIL_RE } from '$lib/fieldLimits';

/** מילוי מראש כשמגיעים מדף ההתחברות עם האימייל שכבר הוקלד שם. */
export const load: PageServerLoad = ({ url, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	const email = cleanEmail(url.searchParams.get('email')).slice(0, 254);
	return { email: EMAIL_RE.test(email) ? email : '' };
};

// מבנה אחיד לכל התשובות - כך הדף קורא sent/error/email בלי ענפים.
const reply = (sent: boolean, email: string, error = '') => ({ sent, email, error, at: sent ? Date.now() : 0 });

export const actions: Actions = {
	send: async ({ request, url, fetch, locals }) => {
		const { t } = createTranslator(locals.locale);
		const form = await request.formData();
		// רווחים ותווי כיווניות מהדבקה (וואטסאפ) לא הופכים כתובת תקינה ללא תקינה
		const email = cleanEmail(form.get('email'));
		if (!email) return fail(400, reply(false, email, `${t('form.missing')} ${t('forgot.yourEmail')}`));
		if (!EMAIL_RE.test(email)) {
			return fail(400, reply(false, email, t('forgot.invalidEmail')));
		}
		try {
			await requestPasswordReset(email, url.origin, fetch);
		} catch (err) {
			// בלי האימייל עצמו: הסטטוס וההודעה של Strapi ואורך הכתובת
			console.warn(
				'[forgot-password] failed:',
				JSON.stringify({
					kind: err instanceof RecoveryError ? err.kind : 'unknown',
					status: err instanceof RecoveryError ? err.status : null,
					detail: err instanceof RecoveryError ? err.detail : String(err).slice(0, 120),
					emailLen: email.length
				})
			);
			if (err instanceof RecoveryError && err.kind === 'rate') {
				return fail(429, reply(false, email, t('forgot.tooMany')));
			}
			return fail(503, reply(false, email, t('forgot.tempFail')));
		}
		return reply(true, email);
	}
};
