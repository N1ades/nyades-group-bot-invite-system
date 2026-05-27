use base64::{engine::general_purpose, Engine as _};
use rusqlite::Connection;
use serde::Deserialize;
use std::env;
use std::path::PathBuf;

#[derive(Deserialize)]
struct CookieEntry {
    #[serde(rename = "Domain")]
    domain: String,
    #[serde(rename = "Name")]
    name: String,
    #[serde(rename = "Value")]
    value: String,
}

pub fn load_cookies() -> Result<String, String> {
    let app_data = env::var("APPDATA").map_err(|_| "APPDATA не найдена")?;

    let mut db_path = PathBuf::from(app_data);
    db_path.push("VRCX");
    db_path.push("VRCX.sqlite3");

    if !db_path.exists() {
        return Err(format!("VRCX.sqlite3 не найден: {:?}", db_path));
    }

    let conn = Connection::open(&db_path).map_err(|e| format!("Ошибка открытия БД: {}", e))?;

    // 1. Get table info dynamically just like the Node version
    let mut stmt = conn
        .prepare("PRAGMA table_info(cookies)")
        .map_err(|e| e.to_string())?;
    let pk_name: String;
    {
        let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
        if let Some(row) = rows.next().map_err(|e| e.to_string())? {
            // Index 1 in PRAGMA table_info corresponds to the column 'name'
            pk_name = row.get(1).map_err(|e| e.to_string())?;
        } else {
            return Err("Не удалось прочитать структуру таблицы cookies.".to_string());
        }
    }

    // 2. Query the value using the dynamic PK
    let query = format!("SELECT value FROM cookies WHERE {}='default'", pk_name);
    let mut stmt = conn.prepare(&query).map_err(|e| e.to_string())?;

    let value_base64: String = stmt
        .query_row([], |row| row.get(0))
        .map_err(|_| "Cookies пусты — залогинься в VRCX.".to_string())?;

    // 3. Decode base64
    let decoded_bytes = general_purpose::STANDARD
        .decode(&value_base64)
        .map_err(|e| format!("Ошибка декодирования base64: {}", e))?;

    let json_str = String::from_utf8(decoded_bytes).map_err(|e| e.to_string())?;

    // 4. Parse JSON
    let cookie_entries: Vec<CookieEntry> =
        serde_json::from_str(&json_str).map_err(|e| format!("Ошибка парсинга JSON: {}", e))?;

    let mut cookies = Vec::new();
    let mut has_auth = false;

    for c in cookie_entries {
        if c.domain == "api.vrchat.cloud" {
            cookies.push(format!("{}={}", c.name, c.value));
            if c.name == "auth" {
                has_auth = true;
            }
        }
    }

    if !has_auth {
        return Err("authcookie не найден — залогинься в VRCX.".to_string());
    }

    Ok(cookies.join("; "))
}
