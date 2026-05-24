/**
 * VRChat Group Finder v2 (Node.js Нативный)
 * ========================================
 * - Автоматически читает authcookie из VRCX.sqlite3 через node:sqlite
 * - Запоминает выбранную группу между запусками
 * - Живой мониторинг: обновляется при нажатии R
 * - Показывает кто из инстанса состоит в твоей группе
 * * Требования: Node.js 22.5.0+ (для node:sqlite) и 22.6.0+ (для strip-types)
 * Запуск: node --experimental-strip-types --experimental-sqlite vrc_group_finder.ts
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { getCurrentInstancePlayers } from './src/logs-parser.ts';
import { loadCookies } from './src/vrcx.ts';


const SAVE_FILE = path.join(typeof import.meta.dirname !== 'undefined' ? import.meta.dirname : process.cwd(), 'vrc_gf_save.json');

const BASE_URL = 'https://api.vrchat.cloud/api/1';
const HEADERS = { 'User-Agent': 'VRCGroupFinder' };

interface Group {
    groupId: string;
    name: string;
}

interface CheckedUser {
    name: string;
    inGroup: boolean;
    isPrivate: boolean;
}

interface State {
    me: string;
    group: Group | null;
    instance: string | null;
    instanceCache: string | null;
    checked: Map<string, CheckedUser>;
    total: number;
    matched: [string, string][];
    hidden: [string, string][];
    status: string;
    lastUpdate: string;
    error: string;
}

function saveChoice(groupId: string, groupName: string): void {
    fs.writeFileSync(SAVE_FILE, JSON.stringify({ groupId, name: groupName }), 'utf-8');
}

function loadChoice(): Group | null {
    try {
        if (fs.existsSync(SAVE_FILE)) {
            return JSON.parse(fs.readFileSync(SAVE_FILE, 'utf-8')) as Group;
        }
    } catch {
        
    }
    return null;
}

async function getMe(cookie: string): Promise<any> {
    const res = await fetch(`${BASE_URL}/auth/user`, { headers: { ...HEADERS, Cookie: cookie } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

async function getMyGroups(cookie: string, uid: string): Promise<any[]> {
    const res = await fetch(`${BASE_URL}/users/${uid}/groups?n=100`, { headers: { ...HEADERS, Cookie: cookie } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<any[]>;
}

async function getUserGroups(cookie: string, uid: string): Promise<{ groups: Set<string>, isPrivate: boolean }> {
    try {
        const res = await fetch(`${BASE_URL}/users/${uid}/groups?n=100`, { headers: { ...HEADERS, Cookie: cookie } });
        if (res.status === 200) {
            const data = await res.json() as any[];
            return { groups: new Set(data.map((g: any) => g.groupId)), isPrivate: false };
        }
        if (res.status === 403) return { groups: new Set(), isPrivate: true };
        return { groups: new Set(), isPrivate: false };
    } catch {
        return { groups: new Set(), isPrivate: false };
    }
}

async function inviteUserToGroup(cookie: string, groupId: string, userId: string, debug: boolean = false): Promise<{ success: boolean, error?: string }> {
    try {
        const url = `${BASE_URL}/groups/${groupId}/invites`;
        const body = {
            userId: userId,
            confirmOverrideBlock: true
        };

        if (debug) {
            console.log(`    [DEBUG] URL: ${url}`);
            console.log(`    [DEBUG] Body: ${JSON.stringify(body)}`);
        }

        const res = await fetch(url, {
            method: 'POST',
            headers: {
                ...HEADERS,
                Cookie: cookie,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body)
        });

        if (debug) {
            console.log(`    [DEBUG] Status: ${res.status}`);
        }

        if (res.status === 200) {
            return { success: true };
        } else {
            // Читаем тело ответа для получения деталей ошибки
            let errorDetails = '';
            try {
                const errorBody = await res.json();
                if (errorBody.error) {
                    errorDetails = errorBody.error.message || JSON.stringify(errorBody.error);
                } else {
                    errorDetails = JSON.stringify(errorBody);
                }
            } catch {
                errorDetails = await res.text();
            }

            if (debug) {
                console.log(`    [DEBUG] Error body: ${errorDetails}`);
            }

            if (res.status === 400) {
                return { success: false, error: `Неверный запрос: ${errorDetails}` };
            } else if (res.status === 401) {
                return { success: false, error: `Не авторизован: ${errorDetails}` };
            } else if (res.status === 403) {
                return { success: false, error: `Нет прав: ${errorDetails}` };
            } else if (res.status === 404) {
                return { success: false, error: `Не найдено: ${errorDetails}` };
            } else {
                return { success: false, error: `HTTP ${res.status}: ${errorDetails}` };
            }
        }
    } catch (e: any) {
        return { success: false, error: `Исключение: ${e.message}` };
    }
}


function clearConsole(): void {
    process.stdout.write(process.platform === 'win32' ? '\x1Bc' : '\x1B[2J\x1B[3J\x1B[H');
}

function promptEnter(msg: string): Promise<void> {
    return new Promise(resolve => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        rl.question(msg, () => { rl.close(); resolve(); });
    });
}

function render(state: State): void {
    clearConsole();
    const W = 56;
    console.log('═'.repeat(W));
    console.log('  VRChat Group Finder  v2 (Node.js Native)');
    console.log('═'.repeat(W));

    if (state.me) console.log(`  👤 ${state.me}\n`);

    if (state.group) {
        console.log(`  🔍 Группа : ${state.group.name}`);
        console.log(`            (${state.group.groupId})\n`);
    } else {
        console.log('  🔍 Группа : не выбрана\n');
    }

    if (state.instance) console.log(`  🌍 Инстанс: ${state.instance}`);
    else console.log('  🌍 Инстанс: не определён (зайди в мир)');

    console.log(`  👥 Игроков: ${state.total}\n`);

    if (state.status) {
        console.log(`  ⏳ ${state.status}`);
    } else if (state.matched.length > 0) {
        console.log(`  ✅ В группе (${state.matched.length}):`);
        for (const [name] of state.matched) console.log(`      • ${name}`);
    } else {
        console.log('  — Никого из группы в инстансе нет');
    }

    if (state.hidden.length > 0) {
        console.log(`\n  🔒 Закрытый профиль (${state.hidden.length}):`);
        for (const [name] of state.hidden) console.log(`      • ${name}`);
    }

    if (state.lastUpdate) console.log(`\n  🕐 Обновлено: ${state.lastUpdate}`);
    if (state.error) console.log(`\n  ❌ ${state.error}`);

    console.log('\n' + '─'.repeat(W));
    console.log('  [R] Обновить   [G] Группа   [I] Пригласить   [Q] Выход');
    console.log('─'.repeat(W));
}



async function pickGroup(cookie: string, myId: string): Promise<Group | null> {
    clearConsole();
    console.log('═'.repeat(56));
    console.log('  Выбор группы');
    console.log('═'.repeat(56));
    console.log('\n  ⏳ Загружаю список групп...');

    let groups: any[];
    try {
        groups = await getMyGroups(cookie, myId);
    } catch (e: any) {
        console.log(`\n  ❌ Ошибка: ${e.message}`);
        await promptEnter('\n  Нажми Enter чтобы вернуться...');
        return null;
    }

    if (!groups || groups.length === 0) {
        console.log('\n  У тебя нет групп.');
        await promptEnter('\n  Нажми Enter чтобы вернуться...');
        return null;
    }

    clearConsole();
    console.log('═'.repeat(56));
    console.log('  Выбор группы');
    console.log('═'.repeat(56));
    console.log();
    groups.forEach((g, i) => {
        console.log(`  [${(i + 1).toString().padStart(2, ' ')}] ${g.name || '???'}`);
    });

    return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        const ask = () => {
            rl.question('\n  Введи номер: ', (raw) => {
                const idx = parseInt(raw.trim(), 10) - 1;
                if (!isNaN(idx) && idx >= 0 && idx < groups.length) {
                    rl.close();
                    resolve({ groupId: groups[idx].groupId, name: groups[idx].name });
                } else {
                    console.log('  Неверный номер.');
                    ask();
                }
            });
        };
        ask();
    });
}

async function inviteUsersMenu(cookie: string, groupId: string, state: State): Promise<void> {
    clearConsole();
    console.log('═'.repeat(56));
    console.log('  Пригласить в группу');
    console.log('═'.repeat(56));

    // Собираем всех игроков, которые НЕ в группе
    const notInGroup: [string, string][] = [];
    for (const [uid, data] of state.checked.entries()) {
        if (!data.inGroup && !data.isPrivate) {
            notInGroup.push([data.name, uid]);
        }
    }

    if (notInGroup.length === 0) {
        console.log('\n  Нет игроков для приглашения.');
        console.log('  (Все либо уже в группе, либо имеют закрытый профиль)');
        await promptEnter('\n  Нажми Enter чтобы вернуться...');
        return;
    }

    console.log('\n  Выбери игроков для приглашения:\n');
    notInGroup.forEach(([name], i) => {
        console.log(`  [${(i + 1).toString().padStart(2, ' ')}] ${name}`);
    });
    console.log(`  [${(notInGroup.length + 1).toString().padStart(2, ' ')}] Пригласить всех`);
    console.log(`  [ 0] Отмена`);

    return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        const ask = () => {
            rl.question('\n  Введи номер (или несколько через запятую): ', async (raw) => {
                const input = raw.trim();
                
                if (input === '0') {
                    rl.close();
                    resolve();
                    return;
                }

                const indices = input.split(',').map(s => parseInt(s.trim(), 10));
                const toInvite: [string, string][] = [];

                // Проверяем "пригласить всех"
                if (indices.includes(notInGroup.length + 1)) {
                    toInvite.push(...notInGroup);
                } else {
                    for (const idx of indices) {
                        if (!isNaN(idx) && idx >= 1 && idx <= notInGroup.length) {
                            toInvite.push(notInGroup[idx - 1]);
                        }
                    }
                }

                if (toInvite.length === 0) {
                    console.log('  Неверный выбор.');
                    ask();
                    return;
                }

                rl.close();

                // Спрашиваем, нужен ли режим отладки
                const rl2 = readline.createInterface({ input: process.stdin, output: process.stdout });
                const debugMode = await new Promise<boolean>((resolveDebug) => {
                    rl2.question('\n  Включить режим отладки? (y/n): ', (answer) => {
                        rl2.close();
                        resolveDebug(answer.toLowerCase() === 'y' || answer.toLowerCase() === 'д');
                    });
                });

                // Отправляем приглашения
                console.log(`\n  Отправляю приглашения...`);
                let success = 0;
                let failed = 0;

                for (const [name, uid] of toInvite) {
                    console.log(`\n  • ${name} (${uid})...`);
                    const result = await inviteUserToGroup(cookie, groupId, uid, debugMode);
                    if (result.success) {
                        console.log(`    ✅ Приглашение отправлено`);
                        success++;
                    } else {
                        console.log(`    ❌ ${result.error}`);
                        failed++;
                    }
                }

                console.log(`\n  ═══════════════════════════════════════════════════════`);
                console.log(`  Готово! Успешно: ${success}, Ошибок: ${failed}`);
                await promptEnter('\n  Нажми Enter чтобы вернуться...');
                resolve();
            });
        };
        ask();
    });
}


async function scan(cookie: string, myId: string, groupId: string, state: State): Promise<void> {

    const { instanceId, players } = getCurrentInstancePlayers();
    players.delete(myId);

    state.instance = instanceId || 'не определён';
    state.total = players.size;

    if (instanceId !== state.instanceCache) {
        state.instanceCache = instanceId;
        state.checked.clear();
    }

    for (const uid of Array.from(state.checked.keys())) {
        if (!players.has(uid)) state.checked.delete(uid);
    }

    const newPlayers = new Map<string, string>();
    for (const [uid, name] of players.entries()) {
        if (!state.checked.has(uid)) newPlayers.set(uid, name);
    }

    if (newPlayers.size > 0) {
        let current = 1;
        const totalNew = newPlayers.size;
        for (const [uid, name] of newPlayers.entries()) {
            state.status = `Проверяю ${current}/${totalNew}: ${name}...`;
            render(state);

            const { groups, isPrivate } = await getUserGroups(cookie, uid);
            const inGroup = groups.has(groupId);
            state.checked.set(uid, { name, inGroup, isPrivate });
            current++;
        }
    }

    state.matched = [];
    state.hidden = [];
    for (const [uid, data] of state.checked.entries()) {
        if (data.inGroup) state.matched.push([data.name, uid]);
        else if (data.isPrivate) state.hidden.push([data.name, uid]);
    }

    state.status = '';
    const now = new Date();
    const timeStr = [now.getHours(), now.getMinutes(), now.getSeconds()]
        .map(n => n.toString().padStart(2, '0')).join(':');
    state.lastUpdate = timeStr;
}




async function main(): Promise<void> {
    clearConsole();
    console.log('═'.repeat(56));
    console.log('  VRChat Group Finder  v2');
    console.log('═'.repeat(56));
    console.log('\n  📂 Читаю VRCX.sqlite3...');

    let cookie: string;
    try {
        cookie = loadCookies();
    } catch (e: any) {
        console.log(`\n  ❌ ${e.message}`);
        await promptEnter('\n  Нажми Enter чтобы выйти...');
        return;
    }

    console.log('  ⏳ Подключаюсь к API...');
    let me: any;
    try {
        me = await getMe(cookie);
    } catch {
        console.log('\n  ❌ Ошибка авторизации. Перезапусти VRCX и попробуй снова.');
        await promptEnter('\n  Нажми Enter чтобы выйти...');
        return;
    }

    const myId = me.id;
    const myName = me.displayName;

    let group = loadChoice();
    if (!group) {
        group = await pickGroup(cookie, myId);
        if (!group) return;
        saveChoice(group.groupId, group.name || group.groupId);
    }

    const state: State = {
        me: `${myName} (${myId})`,
        group: group,
        instance: null,
        instanceCache: null,
        checked: new Map(),
        total: 0,
        matched: [],
        hidden: [],
        status: '',
        lastUpdate: '',
        error: '',
    };

    render(state);
    await scan(cookie, myId, group.groupId, state);
    render(state);

    readline.emitKeypressEvents(process.stdin);
    if (process.stdin.isTTY) process.stdin.setRawMode(true);

    let isScanning = false;

    process.stdin.on('keypress', async (str, key) => {
        if (key && key.ctrl && key.name === 'c') {
            quit();
            return;
        }

        if (isScanning) return;
        const ch = (str || '').toUpperCase();

        if (ch === 'Q') {
            quit();
        } else if (ch === 'R') {
            isScanning = true;
            await scan(cookie, myId, state.group!.groupId, state);
            render(state);
            isScanning = false;
        } else if (ch === 'G') {
            isScanning = true;
            if (process.stdin.isTTY) process.stdin.setRawMode(false);

            const newGrp = await pickGroup(cookie, myId);
            
            if (process.stdin.isTTY) process.stdin.setRawMode(true);
            
            if (newGrp) {
                state.group = newGrp;
                state.matched = [];
                state.hidden = [];
                state.status = '';
                state.checked.clear();
                state.instanceCache = null;
                saveChoice(newGrp.groupId, newGrp.name || newGrp.groupId);
                await scan(cookie, myId, state.group.groupId, state);
            }

            render(state);
            isScanning = false;
        } else if (ch === 'I') {
            isScanning = true;
            if (process.stdin.isTTY) process.stdin.setRawMode(false);

            await inviteUsersMenu(cookie, state.group!.groupId, state);

            if (process.stdin.isTTY) process.stdin.setRawMode(true);
            render(state);
            isScanning = false;
        }
    });

    function quit(): void {
        clearConsole();
        console.log('  До встречи! 👋');
        process.exit(0);
    }
}

main().catch(err => {
    console.error('\n❌ Непредвиденная ошибка:', err);
    process.exit(1);
});