// ============================================================
// viewAsAuth.ts — מי רשאי/ת "לצפות כ…" (viewAs.ts), והסשן של "גולש מחובר".
//
// ההרשאה נבדקת בכל בקשה מול הסשן האמיתי, בבדיקה טרייה מול Strapi (adsAdmin.ts → resolveRole):
// כל מנהל/ת של האתר (exp_admin, סופר-אדמין, בעל האתר). העוגייה לבדה לא נותנת כלום.
//
// "גולש מחובר" = חשבון אמיתי אחד משותף לכל הרשת ב-Strapi (viewas-member@gofreeil.com, "גולש לדוגמה"),
// בלי תפקידים ובלי תוכן. הסשן שלו נבנה בדיוק כמו בהתחברות שלו באתר הזה (auth.ts):
// אותו טוקן ואותה פונקציה (sessionFromToken), כולל JWT אישי ל-Strapi לקריאות כמו /users/me.
// ה-JWT מונפק בשרת (POST /api/sso/issue-jwt עם טוקן השרת) ונשמר בזיכרון השרת בלבד — לא לדפדפן,
// לא בעוגייה ולא ביומן. כל כתיבה חסומה ממילא בזמן צפייה.
// ============================================================

import type { Session } from '@auth/sveltekit';
import type { JWT } from '@auth/core/jwt';
import { env } from '$env/dynamic/private';
import { resolveRole, type AdminRole } from './adsAdmin';
import { STRAPI_URL, strapiGet } from './strapiClient';
import { bestStrapiName, getStrapiMe } from './strapiAuth';
import { syncAvatar } from './userAvatar';
import { sessionFromToken } from '../../auth';

export const MEMBER_EMAIL = 'viewas-member@gofreeil.com';
const CACHE_MS = 10 * 60 * 1000;

/** התפקיד האמיתי של מי שמחובר/ת, אם הוא מתיר "צפה כ…" (בדיקה טרייה מול Strapi) */
export async function viewAsRoleOf(real: Session | null): Promise<AdminRole | null> {
    if (!real?.user) return null;
    return resolveRole(real).catch(() => null);
}

interface MemberRecord {
    id: number;
    username?: string | null;
    email?: string | null;
    blocked?: boolean | null;
}

let cached: { at: number; token: JWT } | null = null;
let pending: Promise<{ at: number; token: JWT } | null> | null = null;

/**
 * הטוקן של "גולש מחובר" כמו ש-callback ה-jwt ב-auth.ts בונה אותו בהתחברות באימייל וסיסמה
 * (authorize של credentials + syncAvatar), לפי החשבון המשותף (האימייל, טוקן השרת) ו-JWT אישי שלו.
 * null = לא נמצא / חסום / ההנפקה נכשלה. נשמר בזיכרון השרת כ-10 דקות.
 */
async function loadMemberToken(): Promise<{ at: number; token: JWT } | null> {
    if (cached && Date.now() - cached.at < CACHE_MS) return cached;
    pending ??= fetchMemberToken().finally(() => {
        pending = null;
    });
    return pending;
}

async function fetchMemberToken(): Promise<{ at: number; token: JWT } | null> {
    try {
        const found = await strapiGet<MemberRecord[]>('/api/users', {
            'filters[email][$eqi]': MEMBER_EMAIL,
            'fields[0]': 'id',
            'fields[1]': 'username',
            'fields[2]': 'email',
            'fields[3]': 'blocked',
            limit: '1',
        });
        const user = Array.isArray(found) ? found[0] : undefined;
        if (!user?.id || user.blocked) {
            console.warn('[view-as] member account missing or blocked');
            return null;
        }
        const res = await fetch(STRAPI_URL + '/api/sso/issue-jwt', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.STRAPI_TOKEN ?? ''}` },
            body: JSON.stringify({ email: MEMBER_EMAIL }),
            signal: AbortSignal.timeout(10_000),
        });
        const out = res.ok ? ((await res.json()) as { jwt?: string; userId?: number }) : null;
        if (!out?.jwt || String(out.userId) !== String(user.id)) {
            console.warn('[view-as] member jwt not issued, status', res.status);
            return null;
        }
        const token: JWT = {
            name: bestStrapiName({ username: user.username ?? '' }),
            email: user.email ?? MEMBER_EMAIL,
            provider: 'credentials',
            dbUserId: String(user.id),
            strapiJwt: out.jwt,
        };
        await syncAvatar(token, out.jwt, getStrapiMe);
        cached = { at: Date.now(), token };
        return cached;
    } catch (e) {
        console.warn('[view-as] member load failed:', e instanceof Error ? e.message.slice(0, 120) : 'error');
        return null;
    }
}

/** הסשן של "גולש מחובר": באותה sessionFromToken של auth.ts, מהטוקן שלמעלה. null = לא זמין */
export async function memberSession(expires: string): Promise<Session | null> {
    const m = await loadMemberToken();
    if (!m) return null;
    const token = { ...m.token };
    const base = { expires, user: { name: token.name, email: token.email, image: token.picture } } as Session;
    return sessionFromToken(base, token);
}
