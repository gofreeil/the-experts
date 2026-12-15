import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAd, isAdOwner, updateAdContent, normalizeLanding, adWriteSummary } from '$lib/server/adsStore';
import { retryOnce5xx } from '$lib/server/strapiClient';
import { ownerCandidateKeys } from '$lib/server/ownership';
import { notifyAdminsAdEdited } from '$lib/server/adsNotify';
import { resolveRole } from '$lib/server/adsAdmin';
import { adPayloadIssue } from '$lib/server/adBudget';
import { createTranslator } from '$lib/i18n/translate';

// עריכה מחדש של מודעה קיימת בידי המפרסם שהעלה אותה (דשבורד הנכס →
// הבונה → שלב השליחה), או בידי סופר-אדמין (מסך ניהול הפרסומות → "ערוך").
// תוכן בלבד: הסטטוס, התוקף, המסלול, התשלום והבעלות נשארים כפי שהיו,
// ורק edited_at מתעדכן.
export const PUT: RequestHandler = async ({ params, request, locals }) => {
    const { t } = createTranslator(locals.locale);
    const session = await locals.auth();
    if (!session?.user) throw error(401, t('api.loginToEdit'));

    const ad = await getAd(params.id);
    if (!ad) throw error(404, t('detail.notFound'));
    const isOwner = isAdOwner(ownerCandidateKeys(session.user), ad);
    if (!isOwner && (await resolveRole(session)) !== 'super_admin') {
        throw error(403, t('api.forbidden'));
    }

    let payload: any;
    try {
        payload = await request.json();
    } catch {
        throw error(400, t('api.badJson'));
    }
    // פרסומת מוכנה (תמונה גמורה מהמפרסם): הטקסט בתוך התמונה, אין סלוגן לדרוש
    const readyMade = payload?.adStyle?.readyMade === true;
    const required = readyMade
        ? ['title', 'mainImage', 'gradient']
        : ['title', 'subtitle', 'mainImage', 'gradient'];
    for (const k of required) {
        if (!payload?.[k] || typeof payload[k] !== 'string') {
            throw error(400, t('api.missingField', { field: k }));
        }
    }
    if (!payload.landing || typeof payload.landing !== 'object') {
        throw error(400, t('api.missingLanding'));
    }

    // אכיפת התקרות גם בשרת — הבילדר אוכף בצד הלקוח, אבל בקשה ישירה עוקפת אותו
    const weightIssue = adPayloadIssue(payload);
    if (weightIssue) throw error(413, weightIssue);

    let fitted: string[] = [];
    try {
        // כשל שרת רגעי (5xx / אין חיבור) מקבל ניסיון חוזר אחד; PUT חוזר על עצמו בבטחה
        fitted = await retryOnce5xx('ads/PUT', () => updateAdContent(params.id, {
            title: payload.title,
            subtitle: payload.subtitle,
            hoverText: payload.hoverText ?? '',
            cta: payload.cta ?? '',
            gradient: payload.gradient,
            logo: payload.logo ?? '',
            mainImage: payload.mainImage,
            mainImageFit: payload.mainImageFit,
            // תמונה ייעודית לנייד (אופציונלי) + המיקום/זום שלה
            mobileImage: payload.mobileImage,
            mobileImageFit: payload.mobileImageFit,
            // העיצוב שנקבע בבילדר נשמר גם בעריכה — בלעדיו עריכת טקסט
            // הייתה מאפסת את מיקום הלוגו, גובה הרצועה וצבע הכותרת
            adStyle: payload.adStyle,
            landing: normalizeLanding(payload.landing),
        }));
        if (fitted.length) {
            console.warn('ads PUT: fields clipped to 255:', fitted.join(', '), adWriteSummary(payload));
        }
    } catch (err) {
        // מה שנשלח, באורכים בלבד (בלי תוכן אישי): "העדכון נכשל" לבדו לא אומר איזה שדה הפיל אותו
        console.error('ads PUT failed:', err, 'sent:', adWriteSummary(payload, { editor: isOwner ? 'owner' : 'admin' }));
        // תקרת koa-body של Strapi (~1MB) — שגיאה שהמפרסם יכול לתקן בעצמו
        if (err instanceof Error && err.message.includes('→ 413')) {
            throw error(413, t('api.tooHeavy'));
        }
        throw error(502, t('api.updateFailed'));
    }

    // העריכה לא עוברת אישור (מודעה מאושרת מתעדכנת באתר מיד) — הצוות חייב
    // לדעת עליה. best-effort: כשל בהתראה לא מפיל את העריכה. עריכה של
    // סופר-אדמין לא מתריעה - הוא עצמו הצוות.
    if (isOwner) {
        await notifyAdminsAdEdited({
            adTitle: payload.title,
            previousTitle: ad.title,
            status: ad.status,
            editorName: session.user.name,
            editorEmail: session.user.email,
            fitted,
        });
    }

    return json({ ok: true, id: params.id, status: ad.status, fitted });
};
