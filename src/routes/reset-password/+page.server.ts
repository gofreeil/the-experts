import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { confirmPasswordReset, RecoveryError, SHARED_COOKIE, sharedCookieOptions } from '$lib/server/recovery';
import { createTranslator } from '$lib/i18n/translate';

// אחרי שהסיסמה נקבעה המשתמש נכנס מיד: שותלים את העוגייה המשותפת gofreeil-auth
// (מחברת אותו גם בשאר אתרי הרשת) וממשיכים לגשר ה-SSO של האתר, שמקים את הסשן.
const AFTER_RESET = '/?welcome=back';

export const load: PageServerLoad = ({ url, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	return { code: (url.searchParams.get('code') || '').trim().slice(0, 400) };
};

const failReset = (status: number, error: string, expired = false) => fail(status, { error, expired });

export const actions: Actions = {
	default: async ({ request, url, cookies, fetch, locals }) => {
		const { t } = createTranslator(locals.locale);
		const form = await request.formData();
		const code = String(form.get('code') || '').trim();
		const password = String(form.get('password') || '');
		const confirm = String(form.get('confirm') || '');

		if (!code) return failReset(400, t('reset.badLink'), true);
		if (password.length < 6) return failReset(400, t('reset.short'));
		if (password !== confirm) return failReset(400, t('reset.nomatch'));

		let jwt: string;
		try {
			jwt = await confirmPasswordReset(code, password, fetch);
		} catch (err) {
			// בלי הקוד והסיסמה: הסטטוס וההודעה של Strapi ואורך הסיסמה
			console.warn(
				'[reset-password] failed:',
				JSON.stringify({
					kind: err instanceof RecoveryError ? err.kind : 'unknown',
					status: err instanceof RecoveryError ? err.status : null,
					detail: err instanceof RecoveryError ? err.detail : String(err).slice(0, 120),
					passwordLen: password.length
				})
			);
			if (err instanceof RecoveryError && err.kind === 'invalid') {
				return failReset(400, t('reset.expired'), true);
			}
			// הקישור עדיין תקף, רק הסיסמה לא התקבלה: נשארים בטופס ובוחרים אחרת
			if (err instanceof RecoveryError && err.kind === 'password') {
				return failReset(400, t('reset.badPassword'));
			}
			if (err instanceof RecoveryError && err.kind === 'rate') {
				return failReset(429, t('reset.rate'));
			}
			return failReset(503, t('reset.temp'));
		}

		cookies.set(SHARED_COOKIE, jwt, sharedCookieOptions(url));
		throw redirect(303, `/auth/community-callback?returnTo=${encodeURIComponent(AFTER_RESET)}`);
	}
};
