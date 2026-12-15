// ============================================================
// viewAsPeople.ts — את מי אפשר לבחור ב"התחבר כ…" (הפס הצף → /api/view-as).
// שתי רשימות: מנהלי האתר, ומשתמש/ת (בלי חיפוש — המפרסמים באתר; עם חיפוש — שם, אימייל או טלפון).
// הרשאת הצפייה עצמה נבדקת ב-viewAsAuth.ts בכל בקשה, והסינון של מי מותר — ב-/api/view-as.
// ============================================================

import { ADMIN_ROLES, OWNER_EMAIL } from './adsAdmin';
import { listAllForAdmin } from './adsStore';
import { strapiGet } from './strapiClient';
import { displayName, fieldParams, getUserRecord, type ViewAsUserRecord } from './viewAsAuth';

export interface ViewAsPerson {
    id: string;
    name: string;
    /** שורת זיהוי קטנה: תפקיד / עיר / אימייל */
    sub: string;
}

const ROLE_LABEL: Record<string, string> = {
    super_admin: 'סופר אדמין',
    exp_admin: 'מנהל/ת המומחים של העם',
};

const person = (u: ViewAsUserRecord, sub = ''): ViewAsPerson => ({
    id: String(u.id),
    name: displayName(u),
    sub: sub || (u.city ?? '').trim() || (u.email ?? ''),
});
const byName = (a: ViewAsPerson, b: ViewAsPerson) => a.name.localeCompare(b.name, 'he');

/** GET /api/users עם טוקן השרת (users-permissions: limit ולא pagination) */
async function findUsers(params: Record<string, string>): Promise<ViewAsUserRecord[]> {
    const out = await strapiGet<ViewAsUserRecord[]>('/api/users', { ...fieldParams(), ...params });
    return Array.isArray(out) ? out : [];
}

/** מנהלי האתר: סופר-אדמין, מנהלי המומחים של העם, ובעל האתר */
export async function listAdmins(): Promise<ViewAsPerson[]> {
    const roles: Record<string, string> = { limit: '100' };
    ADMIN_ROLES.forEach((r, i) => (roles[`filters[app_role][$in][${i}]`] = r));
    const [byRole, owner] = await Promise.all([
        findUsers(roles),
        findUsers({ 'filters[email][$eqi]': OWNER_EMAIL, limit: '1' }),
    ]);
    const seen = new Set<number>();
    return [...owner, ...byRole]
        .filter((u) => !u.blocked && !seen.has(u.id) && !!seen.add(u.id))
        .map((u) => person(u, ROLE_LABEL[u.app_role ?? ''] ?? (u.email?.toLowerCase() === OWNER_EMAIL ? 'בעל/ת האתר' : '')))
        .sort(byName);
}

/** המפרסמים באתר (מי ששלח/ה פרסומת) — הדרך המהירה לראות את האתר כמו משתמש/ת רגיל/ה עם תוכן */
async function advertisers(limit: number): Promise<ViewAsPerson[]> {
    const ads = await listAllForAdmin();
    const ids: string[] = [];
    const emails: string[] = [];
    for (const a of ads) {
        const id = (a.submittedBy.id ?? '').trim();
        const email = (a.submittedBy.email ?? '').trim().toLowerCase();
        if (/^\d{1,12}$/.test(id)) {
            if (!ids.includes(id)) ids.push(id);
        } else if (email && !emails.includes(email)) emails.push(email);
    }
    const found = await Promise.all([
        ...ids.slice(0, limit).map((id) => getUserRecord(id)),
        ...emails.slice(0, limit).map(async (e) => (await findUsers({ 'filters[email][$eqi]': e, limit: '1' }))[0]),
    ]);
    const seen = new Set<number>();
    return found
        .filter((u): u is ViewAsUserRecord => !!u && !u.blocked && !seen.has(u.id) && !!seen.add(u.id))
        .slice(0, limit)
        .map((u) => person(u, `📢 מפרסם/ת${u.city ? ` · ${u.city}` : ''}`));
}

/** חיפוש משתמש/ת לפי שם, כינוי, אימייל או טלפון. בלי חיפוש (פחות מ-2 תווים) — המפרסמים באתר */
export async function searchPeople(q: string, limit = 20): Promise<ViewAsPerson[]> {
    const term = q.trim();
    if (term.length < 2) return advertisers(limit);
    const params: Record<string, string> = { limit: String(limit) };
    ['username', 'nickname', 'email'].forEach((f, i) => (params[`filters[$or][${i}][${f}][$containsi]`] = term));
    const digits = term.replace(/\D/g, '');
    // טלפון נשמר בצורות שונות (050-1234567 / 0501234567 / +972…) — 7 הספרות האחרונות משותפות לכולן
    if (digits.length >= 4) params['filters[$or][3][phone][$containsi]'] = digits.length >= 7 ? digits.slice(-7) : digits;
    const users = await findUsers(params);
    return users.filter((u) => !u.blocked).map((u) => person(u));
}
