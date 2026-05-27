import fs from 'node:fs';
import path from 'node:path';

if (!process.env.LOCALAPPDATA) {
    throw new Error('LOCALAPPDATA не найдена');
}

const LOG_DIR = path.join(process.env.LOCALAPPDATA, '..', 'LocalLow', 'VRChat', 'VRChat');


function findLatestLog(): string | null {
    if (!fs.existsSync(LOG_DIR)) return null;
    const files = fs.readdirSync(LOG_DIR)
        .filter(f => f.startsWith('output_log_') && f.endsWith('.txt'))
        .map(f => {
            const fullPath = path.join(LOG_DIR, f);
            return { file: fullPath, mtime: fs.statSync(fullPath).mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);

    return files.length > 0 ? files[0].file : null;
}

export const getCurrentInstancePlayers = (): { instanceId: string | null, players: Map<string, string> } => {
    const logPath = findLatestLog();
    if (!logPath) {
        throw new Error('Лог VRChat не найден');
    }

    // state.error = '';
    // const { instanceId, players } = parseLog(log);

    const joining = /\[Behaviour\] Joining (wrld_[^\s]+)/;
    const joined = /\[Behaviour\] OnPlayerJoined (.+?) \((usr_[a-f0-9\-]+)\)/;
    const left = /\[Behaviour\] OnPlayerLeft .+? \((usr_[a-f0-9\-]+)\)/;

    let instanceId: string | null = null;
    const players = new Map<string, string>();

    const content = fs.readFileSync(logPath, 'utf-8');
    const lines = content.split('\n');

    for (const line of lines) {
        let match = line.match(joining);
        if (match) {
            instanceId = match[1];
            players.clear();
            continue;
        }
        match = line.match(joined);
        if (match) {
            players.set(match[2], match[1].trim());
            continue;
        }
        match = line.match(left);
        if (match) {
            players.delete(match[1]);
        }
    }

    return { instanceId, players };
}
