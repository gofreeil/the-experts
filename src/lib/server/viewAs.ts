// ============================================================
// viewAs.ts — "צפה כ…" למנהלים: רואים את האתר *בדיוק* כמו גולש מחובר רגיל, או כמו אורח.
//
// אין כאן מסכות ואין קוד מיוחד בדפים. hooks.server.ts מחליף את הסשן עצמו:
//   'member' — הסשן של החשבון המשותף "גולש לדוגמה" (viewAsAuth.ts): בלי תפקידים ובלי תוכן;
//   'guest'  — אין סשן בכלל (כמו מבקר שלא התחבר).
// אין צפייה בשם אדם מסוים. הצפייה לקריאה בלבד: כל בקשת שינוי נחסמת ב-hook עם הסבר,
// וכל כתיבה ל-Strapi באותה בקשה נעצרת ב-strapiClient (רשת ביטחון).
// הבחירה: הפס הצף ViewAsUser.svelte / תפריט הפרופיל → /api/view-as; ההרשאה: viewAsAuth.ts.
// החוזה המשותף לכל אתרי הרשת: ~/.claude/patterns/view-as.md
// הקובץ בלי תלויות בשרת, כדי ש-strapiClient יוכל לייבא אותו בלי מעגל.
// ============================================================

import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';

export const VIEW_AS_COOKIE = 'view_as';
/** עוגייה קריאה בדפדפן (לא httpOnly): צפייה פעילה — אותו ערך כמו view_as */
export const VIEW_AS_ON_COOKIE = 'view_as_on';
/** עוגיות של גרסאות קודמות — נמחקות כשנראות */
export const LEGACY_VIEW_COOKIES = ['view_as_user', 'view_as_mm', 'super_view_role', 'role_sim_active'] as const;
export const VIEW_AS_MAX_AGE = 60 * 60 * 12;
/** העוגייה המשותפת של הרשת (recovery.ts) — שייכת למנהל/ת, ולכן מוסתרת בזמן צפייה */
const SHARED_COOKIE = 'gofreeil-auth';

export type ViewAsMode = 'member' | 'guest';

export const VIEW_AS_NAME: Record<ViewAsMode, string> = { member: 'גולש מחובר', guest: 'אורח' };

/** ערך העוגייה → המצב (null = התצוגה האמיתית / ערך לא מוכר) */
export function parseViewAs(value: string | undefined | null): ViewAsMode | null {
    return value === 'member' || value === 'guest' ? value : null;
}

/** קובע/מוחק את שתי העוגיות יחד (null = חזרה לתצוגה האמיתית) */
export function setViewAs(cookies: Cookies, mode: ViewAsMode | null, secure = true): void {
    if (!mode) {
        cookies.delete(VIEW_AS_COOKIE, { path: '/' });
        cookies.delete(VIEW_AS_ON_COOKIE, { path: '/' });
        return;
    }
    const base = { path: '/', sameSite: 'lax' as const, secure, maxAge: VIEW_AS_MAX_AGE };
    cookies.set(VIEW_AS_COOKIE, mode, { ...base, httpOnly: true });
    cookies.set(VIEW_AS_ON_COOKIE, mode, { ...base, httpOnly: false });
}

/**
 * מחיקת שתי העוגיות על תשובה שלא עברה דרך resolve של SvelteKit (למשל /auth/signout של Auth.js):
 * שם עוגיות שנקבעו ב-event.cookies לא נכתבות לתשובה, ולכן מוסיפים את הכותרות ישירות.
 */
export function clearViewAsOn(response: Response, cookies: Cookies): Response {
    const lines = [VIEW_AS_COOKIE, VIEW_AS_ON_COOKIE].map((n) => cookies.serialize(n, '', { path: '/', maxAge: 0 }));
    try {
        for (const l of lines) response.headers.append('set-cookie', l);
        return response;
    } catch {
        // כותרות קבועות (למשל Response.redirect) — בונים תשובה חדשה עם אותו תוכן
        const headers = new Headers(response.headers);
        for (const l of lines) headers.append('set-cookie', l);
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
}

/**
 * בזמן צפייה העוגייה המשותפת gofreeil-auth (של המנהל/ת) לא קיימת מבחינת האתר: כל מי שקורא אותה
 * (זיהוי פסיבי, תמונת הפרופיל, כניסה אוטומטית) רואה מבקר בלי עוגייה, כמו אצל הגולש/ת האמיתי/ת.
 */
export function hideSharedCookie(event: RequestEvent): void {
    const { cookies } = event;
    const get = cookies.get.bind(cookies);
    const getAll = cookies.getAll.bind(cookies);
    cookies.get = (name, opts) => (name === SHARED_COOKIE ? undefined : get(name, opts));
    cookies.getAll = (opts) => getAll(opts).filter((c) => c.name !== SHARED_COOKIE);
}

/** האם הבקשה הנוכחית בצפייה (גולש מחובר או אורח) — לקריאה בלבד */
export function isViewingAs(): boolean {
    try {
        return !!getRequestEvent().locals.viewAs;
    } catch {
        return false; // מחוץ לבקשה (cron / build)
    }
}
