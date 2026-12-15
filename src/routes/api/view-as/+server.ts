import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { VIEW_AS_NAME, setViewAs } from '$lib/server/viewAs';
import { memberSession, viewAsRoleOf } from '$lib/server/viewAsAuth';

// "צפה כ…" (הפס הצף ViewAsUser.svelte ותפריט הפרופיל) — ראו viewAs.ts. החוזה: ~/.claude/patterns/view-as.md
// כאן תמיד לפי הסשן האמיתי (locals.realAuth), גם כשכבר צופים.

const realSession = async (locals: App.Locals) => {
    try {
        return await (locals.realAuth ?? locals.auth)();
    } catch {
        return null;
    }
};

/** המצב: האם מותר לצפות (לפי הסשן האמיתי), ואיך צופים עכשיו */
export const GET: RequestHandler = async ({ locals, setHeaders }) => {
    setHeaders({ 'cache-control': 'private, no-store' });
    const role = await viewAsRoleOf(await realSession(locals));
    const mode = locals.viewAs?.mode;
    return json({ success: true, admin: !!role, viewAs: mode ? { mode, name: VIEW_AS_NAME[mode] } : null });
};

/**
 * { mode: 'member' } — גולש מחובר · { mode: 'guest' } — אורח · { mode: 'real' } — חזרה לחשבון שלי.
 * רק למנהלי האתר; ה-hook בודק את ההרשאה שוב בכל בקשה.
 */
export const POST: RequestHandler = async ({ locals, request, cookies, url }) => {
    let body: { mode?: unknown } = {};
    try {
        body = await request.json();
    } catch {
        /* גוף ריק */
    }
    const mode = String(body?.mode ?? '');
    if (mode === 'real') {
        setViewAs(cookies, null);
        return json({ success: true });
    }
    if (mode !== 'member' && mode !== 'guest') {
        return json({ success: false, message: 'בחירה לא מוכרת — רעננו את הדף ונסו שוב' }, { status: 400 });
    }
    const real = await realSession(locals);
    if (!real?.user) {
        setViewAs(cookies, null);
        return json({ success: false, message: 'צריך להתחבר כמנהל/ת האתר כדי לצפות כגולש מחובר או כאורח' }, { status: 401 });
    }
    if (!(await viewAsRoleOf(real))) {
        setViewAs(cookies, null);
        return json({ success: false, message: 'הצפייה כגולש מחובר או כאורח פתוחה למנהלי האתר בלבד' }, { status: 403 });
    }
    if (mode === 'member' && !(await memberSession(real.expires))) {
        setViewAs(cookies, null);
        return json(
            {
                success: false,
                message: 'חשבון "גולש לדוגמה" לא נמצא או לא זמין כרגע, ולכן אי אפשר לצפות כגולש מחובר. נסו שוב בעוד דקה; אם זה חוזר — צריך לבדוק שהחשבון viewas-member@gofreeil.com קיים ב-Strapi',
            },
            { status: 503 },
        );
    }
    setViewAs(cookies, mode, url.protocol === 'https:');
    return json({ success: true });
};
