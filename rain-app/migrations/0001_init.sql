-- גשם בקיבוץ מגן — מבנה מסד הנתונים
-- עונת גשם = 1 בספטמבר עד 31 באוגוסט. "start_year" = השנה שבה העונה מתחילה (2026 = תשפ"ז 2026-27).

-- עונות היסטוריות (מטא-דאטה לכל עונה)
CREATE TABLE IF NOT EXISTS seasons (
  start_year     INTEGER PRIMARY KEY,
  label          TEXT NOT NULL,           -- שנה עברית, למשל תשפ"ו
  max_day_mm     REAL,                    -- היום הגשום בעונה (מהטבלה הרב-שנתית)
  max_day_date   TEXT,                    -- YYYY-MM-DD
  source         TEXT NOT NULL DEFAULT 'history'
);

-- סיכומים חודשיים היסטוריים (כ-70 שנה). לעונות עם נתונים יומיים, הסיכום מחושב מ-daily_rain.
CREATE TABLE IF NOT EXISTS monthly_rain (
  start_year  INTEGER NOT NULL REFERENCES seasons(start_year),
  month       INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  mm          REAL NOT NULL DEFAULT 0 CHECK (mm >= 0),
  rain_days   INTEGER NOT NULL DEFAULT 0 CHECK (rain_days >= 0),
  PRIMARY KEY (start_year, month)
);

-- מדידות יומיות (מהעונה הנוכחית והלאה). שורה רק לימים שירד בהם גשם (mm > 0).
CREATE TABLE IF NOT EXISTS daily_rain (
  date        TEXT PRIMARY KEY CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  mm          REAL NOT NULL CHECK (mm > 0 AND mm < 1000),
  note        TEXT,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by  TEXT
);

-- ממוצע רב-שנתי רשמי 1961-2010 (מצטבר לפי עשרות ימים, מתוך קובץ השנה הנוכחית)
CREATE TABLE IF NOT EXISTS normals (
  kind    TEXT NOT NULL,      -- 'dekad_cum' (מצטבר בסוף כל עשרת ימים) | 'month' (ממוצע חודשי)
  idx     INTEGER NOT NULL,   -- dekad: 0..26 (ספט' עשרת 1 = 0) | month: 1..12
  mm      REAL NOT NULL,
  PRIMARY KEY (kind, idx)
);

CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);

-- משתמשי עריכה (מודד הגשם). הסיסמה שמורה כ-PBKDF2-SHA256 בלבד.
CREATE TABLE IF NOT EXISTS users (
  username       TEXT PRIMARY KEY,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('editor')),
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

-- יומן שינויים: כל הזנה/תיקון/מחיקה
CREATE TABLE IF NOT EXISTS audit_log (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  at        TEXT NOT NULL DEFAULT (datetime('now')),
  username  TEXT NOT NULL,
  action    TEXT NOT NULL,       -- insert | update | delete
  date      TEXT NOT NULL,
  old_mm    REAL,
  new_mm    REAL
);

-- הגנה מניחוש סיסמאות
CREATE TABLE IF NOT EXISTS login_attempts (
  ip    TEXT NOT NULL,
  kind  TEXT NOT NULL,
  at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_attempts ON login_attempts (ip, kind, at);
