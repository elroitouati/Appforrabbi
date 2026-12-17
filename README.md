# מעלה הסרטונים

אפליקציית אנדרואיד שבה הרב יהושע מעלה סרטון ערוך פעם אחת, והוא מגיע ליוטיוב, אינסטגרם וטיקטוק. בנוסף יש דשבורד שמחשב כמה כסף מגיע על כל חודש.

## מבנה

| תיקייה | מה יש בה |
|---|---|
| `app/` | אפליקציית Expo (SDK 58, React Native). ה-APK נבנה בענן של Expo |
| `supabase/functions/` | שלוש Edge Functions: `vu-ai` (כותרת ותיאור עם Claude), `vu-youtube`, `vu-buffer` |
| `supabase/migrations/` | הטבלאות (`vu_*`) בתוך פרויקט Supabase של my-day |
| `design/prototype.html` | אב הטיפוס שאושר |

## איך הקובץ עובר בלי דחיסה

- **יוטיוב:** השרת פותח "העלאה ניתנת להמשך" ומחזיר לטלפון כתובת חד-פעמית. הטלפון שולח לשם את הקובץ המקורי בחלקים של 4MB. תזמון נעשה ב-`publishAt` של יוטיוב.
- **אינסטגרם וטיקטוק:** הטלפון שולח את הקובץ בחלקים ל-`vu-buffer`, והפונקציה מעבירה כל חלק כמו שהוא ל-Buffer. מפתח ה-API של Buffer נשאר בשרת. הקובץ עולה ל-Buffer פעם אחת ומשמש לשני הפוסטים.
- הסרטון לא נשמר ב-Supabase Storage, ולכן אין בעיה עם מגבלת 50MB של התוכנית החינמית.

## סודות שצריך להגדיר ב-Supabase (Edge Function Secrets)

| שם | בשביל |
|---|---|
| `ANTHROPIC_API_KEY` | כתיבת כותרת ותיאור |
| `BUFFER_API_KEY` | מפתח חדש עם הרשאות `posts:write`, `posts:read`, `assets:write`, `assets:read` |
| `BUFFER_ORG_ID` | מזהה הארגון ב-Buffer |
| `BUFFER_IG_CHANNEL_ID`, `BUFFER_TT_CHANNEL_ID` | הערוצים של הרב ב-Buffer |
| `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN` | גישה לערוץ היוטיוב של הרב |

כל עוד סוד לא מוגדר, הרשת מוצגת באפליקציה כ"לא מחובר" ואי אפשר לבחור בה.

## משתמשים

משתמש מקבל גישה רק כשיש לו שורה ב-`vu_members` (`admin` או `uploader`). המנהל רואה את הדשבורד והמחירים, ומי שמוגדר כ-uploader רואה העלאה ורשימת סרטונים.

## בנייה

```bash
cd app
npx eas-cli@latest build -p android --profile apk
```
