import { createHash } from 'crypto';

// ה-Strapi המשותף של יוצאים לחירות — רשימת המשתמשים המאוחדת לכל האתרים.
export const STRAPI_URL = 'https://api.gofreeil.com';

export interface StrapiUser {
	id: number;
	username: string;
	email: string;
	// שדות שם אפשריים — רק אם ה-Strapi המשותף שומר שם אמיתי (לא מובטחים)
	name?: string;
	displayName?: string;
	firstname?: string;
	lastname?: string;
	/** תמונת הפרופיל: קישור (Google/Facebook) או data:image שהועלה ידנית בקהילה */
	avatar_url?: string | null;
}

/**
 * האם המחרוזת היא מזהה־מכונה של ספק OAuth (google_1164…, facebook_123…) ולא שם אמיתי.
 * ה-Strapi המשותף יוצר למשתמשי OAuth username בצורת "<provider>_<id>" — אסור להציג אותו.
 */
export function isMachineUsername(name: string): boolean {
	return /^[a-z][a-z0-9]*[_-]\d{5,}$/i.test(name.trim());
}

/** בוחר את השם האמיתי הטוב ביותר שקיים על רשומת ה-Strapi (username כברירת מחדל) */
export function bestStrapiName(u: Partial<StrapiUser>): string {
	const full = [u.firstname, u.lastname].filter(Boolean).join(' ').trim();
	return (u.name || u.displayName || full || u.username || '').trim();
}

/**
 * שם תצוגה ידידותי: שם אמיתי אם קיים; אחרת נגזר מהאימייל (החלק שלפני ה-@).
 * לעולם לא מחזיר מזהה־מכונה כמו google_1164… .
 */
export function friendlyName(rawName: string | null | undefined, email: string | null | undefined): string {
	const name = (rawName ?? '').trim();
	if (name && !name.includes('@') && !isMachineUsername(name)) return name;
	const local = (email ?? '').split('@')[0] ?? '';
	if (!local) return '';
	return local
		.split(/[._-]+/)
		.filter(Boolean)
		.map((w) => w.charAt(0).toUpperCase() + w.slice(1))
		.join(' ');
}

/** קריאת ערך עוגייה מתוך כותרת Cookie גולמית */
export function readCookie(cookieHeader: string | null | undefined, name: string): string | null {
	if (!cookieHeader) return null;
	for (const part of cookieHeader.split(';')) {
		const idx = part.indexOf('=');
		if (idx === -1) continue;
		if (part.slice(0, idx).trim() === name) {
			return decodeURIComponent(part.slice(idx + 1).trim());
		}
	}
	return null;
}

/**
 * כשל בהתחברות/הרשמה מול ה-Strapi המשותף. status 0 = אין חיבור/פג הזמן.
 * `detail` היא ההודעה של Strapi (באנגלית) — לסיווג וליומן בלבד, לא לתצוגה.
 */
export class StrapiAuthError extends Error {
	status: number;
	detail: string;
	constructor(op: string, status: number, detail: string) {
		super(`[Strapi] ${op} → ${status}${detail ? `: ${detail}` : ''}`);
		this.name = 'StrapiAuthError';
		this.status = status;
		this.detail = detail;
	}
}

/** סיבת כישלון בעברית פשוטה מאחורי הקלעים: מה לומר למשתמש ומה לעשות */
export type AuthFailKind =
	| 'invalid' // אימייל/סיסמה שגויים
	| 'unconfirmed' // האימייל טרם אושר
	| 'blocked' // החשבון חסום
	| 'rate' // יותר מדי ניסיונות
	| 'server' // Strapi לא זמין / 5xx / פג הזמן
	| 'taken' // אימייל או שם משתמש כבר קיימים (Strapi לא מבדיל ביניהם)
	| 'email' // כתובת האימייל לא תקינה
	| 'password' // הסיסמה לא התקבלה (קצרה/ארוכה מדי)
	| 'username' // שם המשתמש לא התקבל
	| 'other';

/** מסווג שגיאת Strapi לסיבה שאפשר להסביר למשתמש. כל מה שאינו שגיאת Strapi = תקלת שרת */
export function classifyAuthError(err: unknown): AuthFailKind {
	if (!(err instanceof StrapiAuthError)) return 'server';
	const { status } = err;
	const d = err.detail.toLowerCase();
	if (status === 0 || status >= 500) return 'server';
	if (status === 429) return 'rate';
	// הסדר חשוב: "Your account email is not confirmed" ו-"Email or Username are already taken" מכילות "email"
	if (/not confirmed/.test(d)) return 'unconfirmed';
	if (/blocked/.test(d)) return 'blocked';
	if (/already taken|already in use|already exist/.test(d)) return 'taken';
	if (/invalid identifier or password/.test(d)) return 'invalid';
	if (/email/.test(d)) return 'email';
	if (/password/.test(d)) return 'password';
	if (/username/.test(d)) return 'username';
	return status === 400 || status === 401 ? 'invalid' : 'other';
}

/** error.message מגוף תשובה של Strapi; גוף שאינו JSON נחתך ונשאר כטקסט */
function strapiMessage(text: string): string {
	try {
		const m = JSON.parse(text)?.error?.message;
		if (typeof m === 'string') return m.slice(0, 200);
	} catch {
		/* לא JSON */
	}
	return text.slice(0, 200);
}

const AUTH_TIMEOUT_MS = 10_000;

/** POST ל-Strapi המשותף: כשל רשת או פקיעת זמן הופכים ל-StrapiAuthError עם status 0 */
async function authPost(op: string, path: string, body: unknown): Promise<Response> {
	let res: Response;
	try {
		res = await fetch(STRAPI_URL + path, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(AUTH_TIMEOUT_MS)
		});
	} catch (e) {
		throw new StrapiAuthError(op, 0, e instanceof Error ? e.message : String(e));
	}
	if (!res.ok) throw new StrapiAuthError(op, res.status, strapiMessage(await res.text().catch(() => '')));
	return res;
}

/** לוגין מול ה-Strapi המשותף */
export async function strapiLogin(identifier: string, password: string): Promise<{ jwt: string; user: StrapiUser }> {
	return (await authPost('login', '/api/auth/local', { identifier, password })).json();
}

/**
 * הרשמה ל-Strapi המשותף. כשאישור-מייל פעיל Strapi יוצר משתמש לא מאומת ולא מחזיר
 * jwt — ולכן jwt אופציונלי, והמתקשר חייב לטפל בהיעדרו (אי אפשר להכניס אותו מיד).
 */
export async function strapiRegister(username: string, email: string, password: string): Promise<{ jwt?: string; user: StrapiUser }> {
	return (await authPost('register', '/api/auth/local/register', { username, email, password })).json();
}

/** אימות JWT מול ה-Strapi המשותף (משמש את כניסת ה-SSO) */
export async function getStrapiMe(jwt: string): Promise<StrapiUser | null> {
	if (!jwt) return null;
	try {
		const res = await fetch(STRAPI_URL + '/api/users/me', {
			headers: { Authorization: `Bearer ${jwt}` }
		});
		if (!res.ok) return null;
		return (await res.json()) as StrapiUser;
	} catch {
		return null;
	}
}

/**
 * מחזיר JWT של ה-Strapi המשותף למשתמש OAuth (Google/Facebook) — יוצר חשבון
 * דטרמיניסטי לפי stableId, כך שאותו משתמש יזוהה תמיד ברשימה המאוחדת.
 */
export async function getOrCreateStrapiJwt(email: string | null | undefined, stableId: string, secret: string): Promise<string | null> {
	if (!email) return null;
	const password = createHash('sha256').update(stableId + secret).digest('hex').slice(0, 32);
	const username = (email.split('@')[0] || stableId).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 24) + '_' + stableId.slice(-4);
	try {
		const { jwt } = await strapiLogin(email, password);
		return jwt;
	} catch (loginErr) {
		try {
			const { jwt } = await strapiRegister(username, email, password);
			return jwt ?? null;
		} catch (regErr) {
			// נכנס בכל זאת (Auth.js), אבל בלי חשבון משותף — חייבים לראות את זה ביומן
			console.warn(
				'[auth] oauth: shared Strapi account not available:',
				loginErr instanceof StrapiAuthError ? loginErr.status : 'login-error',
				regErr instanceof StrapiAuthError ? `${regErr.status} ${regErr.detail}` : 'register-error'
			);
			return null;
		}
	}
}
