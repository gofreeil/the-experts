import { redirect, fail } from '@sveltejs/kit';
import { strapiRegister, classifyAuthError, StrapiAuthError, type AuthFailKind } from '$lib/server/strapiAuth';
import type { PageServerLoad, Actions } from './$types';
import { oauthEnabled } from '../../auth';
import { createTranslator } from '$lib/i18n/translate';
import { clip, cleanEmail, EMAIL_RE } from '$lib/fieldLimits';

export const load: PageServerLoad = async ({ locals, url }) => {
	const session = await locals.auth();
	const redirectTo = url.searchParams.get('redirect') ?? '/';
	if (session?.user) throw redirect(302, redirectTo);
	// כפתור Google/Facebook מוצג רק אם הספק באמת מוגדר (מפתחות ב-env)
	return { redirectTo, oauth: oauthEnabled };
};

/** סיומת מספרית קצרה ששומרת על שם המשתמש ייחודי (Strapi דורש username ייחודי) */
const tag = () => ` ${Math.floor(1000 + Math.random() * 9000)}`;

/** שם התצוגה שנבחר (או חלק האימייל), נחתך לאורך סביר. מינימום 3 תווים נדרש ב-Strapi ("דן" הוא שם של שני תווים) */
function baseUsername(name: string, email: string): string {
	return clip(name.replace(/\s+/g, ' ').trim(), 60) || (email.split('@')[0] ?? '');
}

/** סיבת הכישלון → ההודעה למשתמש. מה שלא ברשימה מקבל "ההרשמה נכשלה" כללית */
const ERR_KEY: Partial<Record<AuthFailKind, 'register.exists' | 'register.emailBad' | 'register.pwBad' | 'register.rate' | 'register.server'>> = {
	taken: 'register.exists',
	email: 'register.emailBad',
	password: 'register.pwBad',
	rate: 'register.rate',
	server: 'register.server'
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const { t } = createTranslator(locals.locale);
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		const email = cleanEmail(form.get('email'));
		const password = String(form.get('password') ?? '');
		// מה שהוקלד חוזר לדף, כך שגם בכישלון שרת שום דבר לא נמחק
		const kept = { name, email };

		if (!email || !password) return fail(400, { error: t('register.needEmailPw'), kind: 'missing', ...kept });
		if (!EMAIL_RE.test(email)) return fail(400, { error: t('register.emailBad'), kind: 'email', ...kept });
		if (password.length < 6) return fail(400, { error: t('register.pwShort'), kind: 'password', ...kept });

		const base = baseUsername(name, email);
		// שמות קצרים מ-3 תווים נדחים ב-Strapi; מי ששמו "דן" מקבל סיומת במקום שגיאה
		let username = base.length >= 3 ? base : `${base}${tag()}`;
		let kind: AuthFailKind | null = null;
		let confirmRequired = false;

		for (let attempt = 1; attempt <= 2; attempt++) {
			try {
				const res = await strapiRegister(username, email, password);
				// אישור-מייל פעיל: המשתמש נוצר אבל אין jwt, ולכן אי אפשר להכניס אותו מיד
				confirmRequired = !res.jwt;
				kind = null;
				break;
			} catch (err) {
				kind = classifyAuthError(err);
				// נרשם בלי תוכן אישי: הסיווג, הסטטוס וההודעה של Strapi ואורך כל שדה
				console.warn(
					'[register] failed:',
					JSON.stringify({
						attempt,
						kind,
						status: err instanceof StrapiAuthError ? err.status : null,
						detail: err instanceof StrapiAuthError ? err.detail : String(err).slice(0, 120),
						lens: { name: name.length, username: username.length, email: email.length, password: password.length }
					})
				);
				// תקלת שרת רגעית: ניסיון נוסף אחד לפני שמודיעים למשתמש
				if (kind === 'server' && attempt === 1) {
					await new Promise((r) => setTimeout(r, 1200));
					continue;
				}
				// Strapi לא מבדיל בין "אימייל תפוס" ל"שם משתמש תפוס". שם תצוגה נפוץ הוא סיבה שכיחה,
				// ולכן מנסים פעם אחת שם עם סיומת לפני שאומרים למשתמש שהאימייל כבר רשום.
				if (kind === 'taken' && attempt === 1) {
					username = `${base}${tag()}`;
					continue;
				}
				break;
			}
		}

		if (kind) {
			const status = kind === 'rate' ? 429 : kind === 'server' ? 503 : 400;
			return fail(status, { error: t(ERR_KEY[kind] ?? 'register.failed'), kind, ...kept });
		}
		// הצלחה — הלקוח יבצע signIn('credentials') עם אותם פרטים, אלא אם נדרש אישור מייל
		return { success: true, confirmRequired, email };
	}
};
