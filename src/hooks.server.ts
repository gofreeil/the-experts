import { handle as authHandle } from './auth';
import { shareSessionHandle } from '$lib/server/sharedSession';
import { ssoAutoAdopt } from '$lib/server/ssoAdopt';
import {
	LEGACY_VIEW_COOKIES,
	VIEW_AS_COOKIE,
	VIEW_AS_ON_COOKIE,
	clearViewAsOn,
	hideSharedCookie,
	parseViewAs,
	setViewAs,
	type ViewAsMode
} from '$lib/server/viewAs';
import { memberSession, viewAsRoleOf } from '$lib/server/viewAsAuth';
import { json, type Handle } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, dirOf, isLocale, toLocale } from '$lib/i18n';

/**
 * נתיב תמונות הפרסומות - ציבורי לחלוטין ולא תלוי-משתמש, ולכן עוקף את
 * שרשרת ה-auth: @auth/sveltekit מוסיף Set-Cookie לכל תשובה, ו-Vercel לעולם
 * לא שומר בקאש הקצה תשובה שנושאת עוגייה. בלי העקיפה ה-CDN היה מחזיר MISS
 * בכל בקשת תמונה, והבייטים היו יוצאים מה-origin מחדש בכל פעם.
 */
const PUBLIC_IMAGE_PATH = /^\/api\/ad-image\/[^/]+\/[^/]+$/;

/**
 * שפת הגולש: ?lang=en|he (ונשמר בעוגייה, כדי ששיתוף קישור באנגלית יעבוד), אחרת העוגייה
 * `lang` שההדר קובע בהחלפת שפה, אחרת עברית. נשמרת ב-event.locals.locale לשימוש
 * ה-layout וההודעות בצד השרת, וקובעת את <html lang dir> כבר ב-SSR.
 */
const localeHandle: Handle = async ({ event, resolve }) => {
	const fromQuery = event.url.searchParams.get(LOCALE_COOKIE);
	if (isLocale(fromQuery)) {
		event.cookies.set(LOCALE_COOKIE, fromQuery, {
			path: '/',
			maxAge: LOCALE_COOKIE_MAX_AGE,
			sameSite: 'lax',
			// ההדר מחליף שפה ע"י כתיבת העוגייה מהדפדפן, ולכן היא לא יכולה להיות httpOnly
			httpOnly: false
		});
		event.locals.locale = fromQuery;
	} else {
		event.locals.locale = toLocale(event.cookies.get(LOCALE_COOKIE));
	}

	const { locale } = event.locals;
	return resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%lang%', locale).replace('%dir%', dirOf(locale))
	});
};

// נתיבי סריקה של בוטים (וורדפרס/PHP/קבצי סודות) — לאתר הזה אין אף אחד מהם. בלי הקיצור כל
// ניסיון כזה מרנדר את דף ה-404 המלא (כולל ה-layout) ועולה זמן CPU; עונים בשורה אחת, ו-s-maxage
// נותן ל-CDN של Vercel לזכור את התשובה כך שחזרה על אותו נתיב לא מגיעה לפונקציה.
const JUNK_PATH =
	/\.(?:php\d*|aspx?|jsp|cgi)$|^\/(?:wp-[^/]*|wordpress|phpmyadmin|cgi-bin|\.env[^/]*|\.git|\.aws|\.ssh)(?:\/|$)/i;

// עוגיית הסשן של Auth.js (גם בגרסה המאובטחת __Secure-, וגם כשהיא מפוצלת ל-.0/.1)
const SESSION_COOKIE = /(?:^|;\s*)[^=;\s]*session-token[^=;]*=/;

/**
 * מבקר בלי עוגיית סשן הוא אנונימי בהכרח, ו-Auth.js היה מחזיר לו null בכל מקרה — אבל רק אחרי
 * שבנה את כל ההגדרות מחדש (וזה קורה בכל בקשה, גם של בוטים). בלי עוגייה — null מיד.
 * רץ אחרי authHandle, כך שנתיבי /auth/* (התחברות) ממשיכים להיות מטופלים כרגיל.
 */
const skipAuthWhenAnonymous: Handle = async ({ event, resolve }) => {
	if (!SESSION_COOKIE.test(event.request.headers.get('cookie') ?? '')) {
		event.locals.auth = async () => null;
	}
	return resolve(event);
};

/** בקשות שמותרות גם בזמן צפייה: מעבר/חזרה, התנתקות והתחברות */
const VIEW_AS_OPEN_PATH = /^\/(?:api\/view-as|logout|auth)(?:\/|$)/;
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const READ_ONLY: Record<ViewAsMode, string> = {
	member: '👤 זו צפייה כגולש מחובר (חשבון "גולש לדוגמה"), לקריאה בלבד: שום שינוי לא נשמר ושום דבר לא נשלח. כדי לפעול — "חזרה" בפס שבפינת המסך.',
	guest: '👻 זו צפייה כאורח, לקריאה בלבד: שום שינוי לא נשמר ושום דבר לא נשלח. כדי לפעול — "חזרה" בפס שבפינת המסך.'
};
const MEMBER_UNAVAILABLE =
	'הצפייה כגולש מחובר הופסקה: חשבון "גולש לדוגמה" לא זמין כרגע, ושום דבר לא נשלח. רעננו את הדף כדי לחזור לחשבון שלך, ונסו לצפות שוב בעוד דקה.';

/** תשובה לבקשה שנעצרה בזמן צפייה: הסבר ברור, בפורמט שהמסך ששלח אותה יודע להציג */
function viewAsBlocked(request: Request, message: string, status = 403): Response {
	// form action של SvelteKit (use:enhance) — failure, כדי שהטופס יציג את ההודעה (הדפים קוראים error / message)
	if (request.headers.get('x-sveltekit-action') === 'true') {
		return json({ type: 'failure', status, data: JSON.stringify([{ error: 1, message: 1 }, message]) });
	}
	const accept = request.headers.get('accept') ?? '';
	if (accept.includes('text/html') && !accept.includes('application/json')) {
		const safe = message.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
		return new Response(
			`<!doctype html><meta charset="utf-8"><body dir="rtl" style="font-family:sans-serif;padding:2em"><p>${safe}</p><p><a href="javascript:history.back()">← חזרה</a></p>`,
			{ status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' } }
		);
	}
	return json({ success: false, ok: false, error: message, message }, { status, headers: { 'cache-control': 'private, no-store' } });
}

/**
 * התנתקות (POST /auth/signout) והתחברות מתוך מצב אורח: Auth.js עונה בעצמו על /auth/*, בלי resolve של
 * SvelteKit, ולכן עוגיות שנמחקות ב-event.cookies לא מגיעות לדפדפן — כאן מוסיפים את המחיקה לתשובה עצמה.
 */
const viewAsAuthPaths: Handle = async ({ event, resolve }) => {
	const { url, request, cookies } = event;
	const signout = request.method === 'POST' && url.pathname === '/auth/signout';
	const guestLogin = url.pathname.startsWith('/auth/') && parseViewAs(cookies.get(VIEW_AS_COOKIE)) === 'guest';
	if (!signout && !guestLogin) return resolve(event);
	return clearViewAsOn(await resolve(event), cookies);
};

/**
 * "צפה כ…" (viewAs.ts): מחליפים את הסשן עצמו — "גולש מחובר" (החשבון המשותף "גולש לדוגמה") או אורח
 * (בלי סשן) — ולכן כל דף ו-API רואים בדיוק חבר/ה רגיל/ה או מבקר/ת, בלי קוד מיוחד בדפים. לקריאה בלבד.
 * העוגייה לבדה לא נותנת כלום: בכל בקשה בודקים שהסשן האמיתי שייך למנהל/ת האתר (viewAsAuth.ts),
 * ואם לא — העוגיות נמחקות והתצוגה אמיתית. כניסה ל-/login או ל-/auth/* מבטלת את מצב האורח.
 */
const viewAsHandle: Handle = async ({ event, resolve }) => {
	const { cookies, request } = event;
	for (const old of LEGACY_VIEW_COOKIES) if (cookies.get(old) !== undefined) cookies.delete(old, { path: '/' });
	const raw = cookies.get(VIEW_AS_COOKIE);
	const mode = parseViewAs(raw);
	if (!mode) {
		// ערך לא מוכר (למשל u:<id> הישן) — מוחקים את שתיהן
		if (raw !== undefined || cookies.get(VIEW_AS_ON_COOKIE) !== undefined) setViewAs(cookies, null);
		return resolve(event);
	}
	const path = event.url.pathname;
	if (mode === 'guest' && (path === '/login' || path.startsWith('/auth/'))) {
		setViewAs(cookies, null);
		return resolve(event);
	}

	const realAuth = event.locals.auth;
	let real = null;
	try {
		real = await realAuth();
	} catch {
		/* סשן לא קריא */
	}
	if (!real?.user || !(await viewAsRoleOf(real))) {
		setViewAs(cookies, null); // אין הרשאה — התצוגה האמיתית
		return resolve(event);
	}
	const session = mode === 'member' ? await memberSession(real.expires) : null;
	if (mode === 'member' && !session) {
		// החשבון המשותף לא זמין: לא חוזרים בשקט לחשבון של המנהל/ת — עוצרים ומסבירים
		console.warn('[view-as] member session unavailable — view ended');
		return clearViewAsOn(viewAsBlocked(request, MEMBER_UNAVAILABLE, 503), cookies);
	}

	event.locals.realAuth = realAuth;
	event.locals.viewAs = { mode };
	hideSharedCookie(event);
	if (!READ_METHODS.has(request.method) && !VIEW_AS_OPEN_PATH.test(path)) {
		console.info(`[view-as] read-only (${mode}): blocked ${request.method} ${path}`);
		return viewAsBlocked(request, READ_ONLY[mode]);
	}
	event.locals.auth = async () => session;
	return resolve(event);
};

/**
 * עוטפים את ה-handle של Auth.js ב-try/catch: אם ה-JWT בעוגייה לא תקין
 * (למשל AUTH_SECRET שונה) @auth/sveltekit עלול לזרוק ולהפיל את כל הדפים.
 * הפתרון: אם זרק — ממשיכים כמשתמש אנונימי.
 */
const authenticate: Handle = async ({ event, resolve }) => {
	if (event.request.method === 'GET' && JUNK_PATH.test(event.url.pathname)) {
		return new Response('Not found', {
			status: 404,
			headers: {
				'content-type': 'text/plain; charset=utf-8',
				'cache-control': 'public, s-maxage=86400'
			}
		});
	}
	if (PUBLIC_IMAGE_PATH.test(event.url.pathname)) {
		event.locals.auth = async () => null;
		return await resolve(event);
	}
	try {
		return await sequence(ssoAutoAdopt, authHandle, skipAuthWhenAnonymous, viewAsHandle, shareSessionHandle)({ event, resolve });
	} catch (err) {
		console.warn('[hooks] auth handle threw - continuing anonymously:', err);
		if (!event.locals.auth) {
			event.locals.auth = async () => null;
		}
		return await resolve(event);
	}
};

export const handle: Handle = sequence(localeHandle, viewAsAuthPaths, authenticate);
