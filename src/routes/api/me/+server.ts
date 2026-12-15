import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveRole } from '$lib/server/adsAdmin';

/**
 * GET /api/me — האם למי שבסשן יש תפקיד ניהול באתר (בצפייה "התחבר כ…" — של האדם שבשמו צופים).
 * תפריט הפרופיל בנייד (+layout.svelte) מציג לפי זה "ניהול פרסומות" ו"התחבר כ…".
 * לא ב-+layout.server.ts בכוונה: בדיקת התפקיד מול Strapi הייתה מעכבת כל טעינת דף. no-store.
 */
export const GET: RequestHandler = async ({ locals, setHeaders }) => {
    setHeaders({ 'cache-control': 'private, no-store' });
    const session = await locals.auth();
    if (!session?.user) return json({ signedIn: false, admin: false });
    return json({ signedIn: true, admin: (await resolveRole(session).catch(() => null)) !== null });
};
