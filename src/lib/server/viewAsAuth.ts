// ============================================================
// viewAsAuth.ts — מי רשאי/ת "להתחבר כ…" ואת מי, והסשן שנבנה בשם האדם הנבחר (ראו viewAs.ts).
//
// בכל בקשה בודקים מחדש מול Strapi, לפי הסשן האמיתי (העוגייה לבדה לא נותנת כלום):
//   סופר-אדמין (או בעל האתר) — כל אדם חוץ מעצמו/ה;
//   מנהל/ת האתר (exp_admin) — כל אדם שאינו סופר-אדמין ואינו בעל האתר.
// ============================================================

import type { Session } from '@auth/sveltekit';
import { OWNER_EMAIL, resolveRole, type AdminRole } from './adsAdmin';
import { strapiGet } from './strapiClient';
import { bestStrapiName, friendlyName } from './strapiAuth';
import { avatarSrc } from './userAvatar';

/** רשומת משתמש ברשימה המשותפת של Strapi — רק השדות שנחוצים לסשן ולרשימות */
export interface ViewAsUserRecord {
    id: number;
    username?: string | null;
    email?: string | null;
    nickname?: string | null;
    phone?: string | null;
    city?: string | null;
    avatar_url?: string | null;
    app_role?: string | null;
    blocked?: boolean | null;
}

/** השדות שמבקשים מ-Strapi (בלי שאלות אבטחה, סודות וכו') */
export const USER_FIELDS = ['id', 'username', 'email', 'nickname', 'phone', 'city', 'avatar_url', 'app_role', 'blocked'];

export const fieldParams = (): Record<string, string> =>
    Object.fromEntries(USER_FIELDS.map((f, i) => [`fields[${i}]`, f]));

const lc = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
const isOwner = (email: string | null | undefined) => lc(email) === OWNER_EMAIL;

/** משתמש לפי המזהה ב-Strapi (טוקן השרת) — undefined אם אין כזה */
export async function getUserRecord(id: string | number): Promise<ViewAsUserRecord | undefined> {
    const key = String(id ?? '').trim();
    if (!/^\d{1,12}$/.test(key)) return undefined;
    try {
        const u = await strapiGet<ViewAsUserRecord>(`/api/users/${key}`, fieldParams());
        return u && typeof u === 'object' && u.id ? u : undefined;
    } catch {
        return undefined;
    }
}

/** התפקיד האמיתי של מי שמחובר/ת, אם הוא מתיר "התחבר כ…" (בדיקה טרייה מול Strapi, ב-adsAdmin.ts) */
export async function viewAsRoleOf(real: Session | null): Promise<AdminRole | null> {
    if (!real?.user) return null;
    return resolveRole(real).catch(() => null);
}

/** האם המחובר/ת (בתפקיד role) רשאי/ת לצפות בשם target */
export function mayViewAs(role: AdminRole, real: Session, target: ViewAsUserRecord): boolean {
    if (String(target.id) === String(real.user.id ?? '')) return false;
    if (lc(target.email) && lc(target.email) === lc(real.user.email)) return false;
    if (role === 'super_admin') return true;
    return target.app_role !== 'super_admin' && !isOwner(target.email);
}

/** האדם שבשמו צופים בבקשה הזאת, אחרי אימות — או null (ואז העוגייה נמחקת) */
export async function resolveViewAsTarget(real: Session | null, id: string): Promise<ViewAsUserRecord | null> {
    const role = await viewAsRoleOf(real);
    if (!role || !real) return null;
    const target = await getUserRecord(id);
    return target && mayViewAs(role, real, target) ? target : null;
}

/** הסשן כפי ש-auth.ts היה בונה אותו אילו האדם עצמו התחבר (בלי ה-JWT האישי שלו ל-Strapi) */
export function sessionFor(target: ViewAsUserRecord, expires: string): Session {
    const email = (target.email ?? '').trim();
    return {
        expires,
        user: {
            id: String(target.id),
            email,
            name: friendlyName(bestStrapiName({ username: target.username ?? '' }), email),
            image: avatarSrc(target.avatar_url) || null,
        },
    } as Session;
}

/** שם להצגה בפס הצפייה ובהודעת "לקריאה בלבד" */
export function displayName(u: ViewAsUserRecord): string {
    const nick = (u.nickname ?? '').trim();
    return nick || friendlyName(bestStrapiName({ username: u.username ?? '' }), u.email) || 'משתמש/ת';
}
