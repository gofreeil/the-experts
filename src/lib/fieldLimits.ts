// עמודות string ב-Strapi מוגבלות ל-255 תווים (text ו-json לא). ערך ארוך יותר לא נדחה
// בצורה מסודרת: מסד הנתונים נכשל, Strapi מחזיר 500 גנרי, והרשומה כולה לא נשמרת
// בגלל שדה אחד. משתמש שהדביק קישור עם טקסט סביבו הפיל כך הגשה שלמה באתר האינדקס.
//
// ולכן לא חוסמים: מתאימים את הערך לאורך המותר ושומרים את השאר, ומודיעים למי
// שמאשר מה הותאם (ראו fitAdColumns).
//   • קישור: מחלצים ממנו את כתובת ה-URL עצמה, ומוסיפים https:// לכתובת חשופה.
//   • טקסט רגיל: נחתך לאורך המותר.
// הקובץ טהור ולכן עובד גם בדפדפן (למשל לחיתוך מיידי לפני שליחה).

export const STRING_MAX = 255;
/** קישור שנשמר בתוך JSON או text (למשל landing.website): אין תקרת עמודה, רק גבול הגיוני */
export const LINK_MAX = 2000;

/** חותך טקסט לאורך שהעמודה מקבלת. לא-מחרוזת הופכת למחרוזת ריקה */
export function clip(value: unknown, max = STRING_MAX): string {
	const s = typeof value === 'string' ? value : value == null ? '' : String(value);
	return s.length > max ? s.slice(0, max) : s;
}

/**
 * כתובת אימייל סבירה: בלי רווחים, עם @ ודומיין שיש בו נקודה, ולא יותר מ-254 תווים (תקרת התקן, וגם
 * עמודת string ב-Strapi). כל מה שפחות מזה Strapi דוחה, וכל מה שיותר מזה שובר את השמירה ב-500.
 */
export const EMAIL_RE = /^(?=.{3,254}$)[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * הקלדה/הדבקה מוואטסאפ מביאה איתה רווחים ותווי כיווניות בלתי נראים סביב האימייל, ו-Strapi דוחה
 * אותם כ"אימייל לא תקין". אימייל לא מכיל רווחים כלל, ולכן מנקים הכול (ומאחדים לאותיות קטנות)
 * ולא חוסמים.
 */
export function cleanEmail(value: unknown): string {
	return (typeof value === 'string' ? value : '')
		.replace(/[\s​-‏‪-‮⁠﻿]/g, '')
		.toLowerCase();
}

/**
 * סכום כפי שאנשים כותבים אותו: "1500", "1,500", "1 500 ₪", "1.500" → 1500. לא מספר, אפס או שלילי → null.
 * שדה type="number" דוחה "1,500" ו-"₪" ומשאיר את הערך ריק בלי שום הסבר, ולכן הסכום נקרא כטקסט.
 * המתקשר בודק תקרה ומסביר.
 */
export function toAmount(raw: unknown): number | null {
	const text = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw : '';
	let s = text.replace(/[\s ,]/g, '');
	// "1.500" / "12.345.678": נקודה כמפריד אלפים (ולא שבר עשרוני)
	if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
	s = s.replace(/[^\d.]/g, '');
	const n = Math.round(Number(s));
	return s && Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * הופך מה שהמשתמש הקליד/הדביק בשדה "אתר" לכתובת https תקינה:
 *   "www.my-site.co.il"              → "https://www.my-site.co.il"
 *   "האתר שלנו: www.x.co.il"          → "https://www.x.co.il"
 *   "האתר שלי: https://a.co.il/x. תודה" → "https://a.co.il/x"
 * ארוכה מהמותר? בלי ?query/#hash; עדיין ארוכה → '' (והמתקשר מודיע שלא נשמר).
 * כל מה שאינו http/https (javascript:, data:, mailto:) נפסל.
 */
export function toUrl(raw: unknown, max = STRING_MAX): string {
	const text = typeof raw === 'string' ? raw.trim() : '';
	if (!text) return '';
	let url = text.match(/https?:\/\/[^\s<>"'`]+/i)?.[0] ?? '';
	if (!url) {
		// דומיין חשוף, גם בתוך משפט ("האתר שלנו: www.x.co.il"): בודקים כל מילה בנפרד. מילה עברית לא תתאים,
		// וסיומת של 2 אותיות לפחות מונעת התאמה ל-"e.g"
		const bareRe = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i;
		const bare = text
			.split(/\s+/)
			.map((w) => w.replace(/[.,;:!?)\]}"'׳״]+$/, ''))
			.find((w) => bareRe.test(w));
		url = bare ? `https://${bare}` : '';
	}
	// סימני פיסוק שנדבקו לסוף הכתובת כשהועתקה מתוך משפט
	url = url.replace(/[.,;:!?)\]}"'׳״]+$/, '');
	if (url.length > max) url = url.split(/[?#]/)[0];
	return url && url.length <= max ? url : '';
}

/** שמות שדות עמודות ה-string של submitted-ads (לפי הסכמה ב-community-backend) */
const AD_COLUMN_LABELS = {
	title: 'כותרת',
	cta: 'כפתור',
	gradient: 'רקע',
	submitted_by_id: 'מזהה מפרסם',
	submitted_by_email: 'אימייל מפרסם',
	submitted_by_name: 'שם מפרסם'
} as const;

export type AdColumnKey = keyof typeof AD_COLUMN_LABELS;

/**
 * מתאים את עמודות ה-string של פרסומת לאורך שהמאגר מקבל (255). משנה את `columns`
 * במקום, ומחזיר את התוויות של מה שנחתך — כדי שהמנהל שמאשר ידע, והיומן יציין.
 * subtitle / hover_text / logo / main_image הן עמודות text, ולכן לא נוגעים בהן.
 */
export function fitAdColumns(columns: Partial<Record<AdColumnKey, string>>): string[] {
	const changed: string[] = [];
	for (const key of Object.keys(AD_COLUMN_LABELS) as AdColumnKey[]) {
		const v = columns[key];
		if (typeof v !== 'string' || v.length <= STRING_MAX) continue;
		columns[key] = v.slice(0, STRING_MAX);
		changed.push(`${AD_COLUMN_LABELS[key]} (נחתך)`);
	}
	return changed;
}
