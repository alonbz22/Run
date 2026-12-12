-- מדידה מצטברת: כשהמודד מרוקן את המד אחרי כמה ימים (שבת, חג, היעדרות),
-- הכמות נרשמת ביום הקריאה ו-accum_days אומר כמה ימים היא מכסה.
-- מדידות כאלה לא נספרות בשיאי "היום הגשום" ובהתפלגות העוצמות.
ALTER TABLE daily_rain ADD COLUMN accum_days INTEGER NOT NULL DEFAULT 1 CHECK (accum_days BETWEEN 1 AND 14);
-- התאריך האחרון שהמודד בדק את המד (גם אם לא ירד גשם) נשמר ב-settings תחת last_reading
