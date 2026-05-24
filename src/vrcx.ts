
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

if (!process.env.APPDATA) {
    throw new Error('APPDATA не найдена');
}

const VRCX_DB = path.join(process.env.APPDATA, 'VRCX', 'VRCX.sqlite3');


export const loadCookies = (): string => {
    if (!fs.existsSync(VRCX_DB)) {
        throw new Error(`VRCX.sqlite3 не найден: ${VRCX_DB}`);
    }


    const db = new DatabaseSync(VRCX_DB);


    const tableInfo = db.prepare('PRAGMA table_info(cookies)').all() as Array<{ name: string }>;
    if (!tableInfo || tableInfo.length === 0) {
        db.close();
        throw new Error('Не удалось прочитать структуру таблицы cookies.');
    }
    const pk = tableInfo[0].name;


    const rows = db.prepare(`SELECT value FROM cookies WHERE ${pk}='default'`).all() as Array<{ value: string }>;
    db.close();

    if (!rows || rows.length === 0) {
        throw new Error('Cookies пусты — залогинься в VRCX.');
    }

    const data = JSON.parse(Buffer.from(rows[0].value, 'base64').toString('utf-8')) as Array<any>;
    const cookies: string[] = [];
    let hasAuth = false;

    for (const c of data) {
        if (c.Domain === 'api.vrchat.cloud') {
            cookies.push(`${c.Name}=${c.Value}`);
            if (c.Name === 'auth') hasAuth = true;
        }
    }

    if (!hasAuth) throw new Error('authcookie не найден — залогинься в VRCX.');
    return cookies.join('; ');
}