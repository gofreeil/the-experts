// שחזור גישה לחשבון מול ה-Strapi המשותף של רשת האתרים (api.gofreeil.com).
// ה-Strapi שולח את המייל; כאן רק מבקשים ממנו, ומוסרים לו את כתובת דף האיפוס
// של האתר הזה כדי שהקישור במייל יחזיר את המשתמש לכאן ולא לאתר אחר ברשת.
import { env } from '$env/dynamic/private';

const STRAPI_URL = (env.STRAPI_URL || 'https://api.gofreeil.com').replace(/\/$/, '');
const TIMEOUT_MS = 8000;

/** העוגייה המשותפת לכל אתרי הרשת (.gofreeil.com) - אחרי איפוס היא מכניסה את המשתמש לכולם. */
export const SHARED_COOKIE = 'gofreeil-auth';

/** invalid = הקישור לא תקף/נוצל; password = הקישור תקף אבל הסיסמה לא התקבלה */
export type RecoveryErrorKind = 'rate' | 'invalid' | 'password' | 'server';

export class RecoveryError extends Error {
	kind: RecoveryErrorKind;
	/** סטטוס HTTP של Strapi (0 = אין חיבור / פג הזמן) והודעתו (אנגלית) — ליומן בלבד, לא לתצוגה */
	status: number;
	detail: string;
	constructor(kind: RecoveryErrorKind, message: string = kind, status = 0, detail = '') {
		super(message);
		this.kind = kind;
		this.status = status;
		this.detail = detail;
	}
}

/** error.message מגוף תשובה של Strapi; גוף שאינו JSON נחתך ונשאר כטקסט */
async function detailOf(res: Response): Promise<string> {
	const text = await res.text().catch(() => '');
	try {
		const m = JSON.parse(text)?.error?.message;
		if (typeof m === 'string') return m.slice(0, 200);
	} catch {
		/* לא JSON */
	}
	return text.slice(0, 200);
}

const RETRY_WAIT_MS = 1200;

async function post(path: string, body: unknown, f: typeof fetch): Promise<Response> {
	const send = async () => {
		try {
			return await f(`${STRAPI_URL}/api/${path}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
		} catch (e) {
			throw new RecoveryError('server', 'Strapi לא זמין', 0, e instanceof Error ? e.message : String(e));
		}
	};
	const res = await send();
	if (res.status < 500) return res;
	// תשובת 5xx: ניסיון חוזר אחד. כשל רשת/פקיעת זמן לא נשלח שוב — ייתכן שהבקשה כן הגיעה (מייל כפול)
	console.warn(`[recovery] ${path} → ${res.status}, retrying once`);
	await new Promise((r) => setTimeout(r, RETRY_WAIT_MS));
	return send();
}

/**
 * שולח מייל שחזור. תשובת השרת זהה גם כשהאימייל לא רשום (אין דליפת "מי רשום"),
 * ולכן הצלחה כאן אומרת רק "הבקשה התקבלה".
 */
export async function requestPasswordReset(email: string, origin: string, f: typeof fetch = fetch): Promise<void> {
	let res = await post('auth/forgot-password', { email, resetUrl: `${origin}/reset-password` }, f);
	// שרת ישן (לפני התמיכה ב-resetUrl) דוחה שדה לא מוכר ב-400 - מנסים בלעדיו.
	if (res.status === 400) res = await post('auth/forgot-password', { email }, f);
	if (res.ok) return;
	const detail = await detailOf(res);
	if (res.status === 429) throw new RecoveryError('rate', 'rate', res.status, detail);
	throw new RecoveryError(res.status >= 500 ? 'server' : 'invalid', `forgot-password → ${res.status}`, res.status, detail);
}

/** קובע סיסמה חדשה עם הקוד מהמייל ומחזיר JWT - המשתמש נכנס מיד. */
export async function confirmPasswordReset(code: string, password: string, f: typeof fetch = fetch): Promise<string> {
	const res = await post('auth/reset-password', { code, password, passwordConfirmation: password }, f);
	if (!res.ok) {
		const detail = await detailOf(res);
		const msg = `reset-password → ${res.status}`;
		if (res.status === 429) throw new RecoveryError('rate', msg, res.status, detail);
		if (res.status >= 500) throw new RecoveryError('server', msg, res.status, detail);
		// 400: Strapi משתמש באותו סטטוס ל"קוד שגוי/נוצל" ול"הסיסמה לא עברה אימות". רק הראשון אומר
		// "בקשו קישור חדש"; השני משאיר את הקישור בתוקף, והמשתמש צריך לבחור סיסמה אחרת.
		const badPassword = /password/i.test(detail) && !/code/i.test(detail);
		throw new RecoveryError(badPassword ? 'password' : 'invalid', msg, res.status, detail);
	}
	const data = await res.json().catch(() => ({}));
	if (!data?.jwt) throw new RecoveryError('server', 'Strapi לא החזיר JWT', res.status, 'no jwt in response');
	return data.jwt as string;
}

/** אפשרויות העוגייה המשותפת. מחוץ ל-gofreeil.com (localhost, תצוגות מקדימות) - עוגייה מקומית בלבד. */
export function sharedCookieOptions(url: URL) {
	const onNetwork = url.hostname === 'gofreeil.com' || url.hostname.endsWith('.gofreeil.com');
	const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
	return {
		path: '/',
		httpOnly: true,
		sameSite: 'lax' as const,
		secure: !local,
		maxAge: 60 * 60 * 24 * 365,
		...(onNetwork ? { domain: '.gofreeil.com' } : {})
	};
}
