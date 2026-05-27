// src/api.ts
import { fetch } from '@tauri-apps/plugin-http';
import { Store } from '@tauri-apps/plugin-store';
import { Dispatch, SetStateAction, useEffect, useState } from 'react';

const BASE_URL = 'https://api.vrchat.cloud/api/1';
const HEADERS = { 'User-Agent': 'VRCGroupFinder' };

export interface Group {
    bannerId: string;
    bannerUrl: string;
    description: string;
    discriminator: string;
    groupId: string;
    iconId: string;
    iconUrl: string;
    id: string;
    isRepresenting: boolean;
    lastPostCreatedAt: string; // ISO 8601 date string
    lastPostReadAt: string | null;
    memberCount: number;
    memberVisibility: string;
    mutualGroup: boolean;
    name: string;
    ownerId: string;
    privacy: string;
    shortCode: string;
}



export interface User {
    userId: string;
    name: string;
    timestamp: number;
    groupFetchTimestamp?: number;
    toBeInvited?: boolean;
}

export interface UsersGroupInvite {
    userId: string;
    groupId: string;
    timestamp: number;
}


export interface UsersGroupFetchTimestamps {
    [userId: string]: number;
}

export interface UserGroup {
    groupId: string;
    userId: string;
    timestamp: number;
}
/**
 * Creates a seeded random number generator.
 * @param seedAstring - The string used to seed the generator.
 * @returns A function that returns a pseudo-random float between 0 (inclusive) and 1 (exclusive).
 */
export function createSeededRandom(seedAstring: string): () => number {
    // 1. Simple hash function to turn the string into a 32-bit integer seed
    let seed = 0;
    for (let i = 0; i < seedAstring.length; i++) {
        seed = (seed << 5) - seed + seedAstring.charCodeAt(i);
        seed |= 0; // Convert to a 32-bit integer
    }

    // 2. Return the Mulberry32 generator function
    return function () {
        let t = seed += 0x6D2B79F5;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// 1. Create the helper extension
export const cutAborted = (signal) => (data) => {
    if (signal?.aborted) {
        console.log('aborted');

        // Return a pending promise that never resolves to completely cut the chain,
        // or throw an error if you prefer to catch it.
        return new Promise(() => { });
    }
    console.log('not aborted');
    return data;
};

export function useStoredState<T>(store: Store | undefined, key: string): [T, Dispatch<SetStateAction<T>>, boolean];

export function useStoredState<T>(store: Store | undefined, key: string, defaultValue: T): [T, Dispatch<SetStateAction<T>>, boolean];

export function useStoredState<T>(store: Store | undefined, key: string, defaultValue?: T) {

    const [value, setValue] = useState<T>(defaultValue as T);
    const [valueInit, setValueInit] = useState<boolean>(false);
    useEffect(() => {
        const controller = new AbortController();
        if (!store) return
        store.get<T>(key)
            .then(cutAborted(controller.signal))
            .then((value) => {
                setValueInit(true);
                if (value === undefined) return;
                setValue(value);
            })
        return () => controller.abort();
    }, [store])
    useEffect(() => {
        const controller = new AbortController();
        if (!store) return
        if (!value) return
        if (!valueInit) return
        store.set(key, value)
            .then(cutAborted(controller.signal))
            .then(store.save.bind(store))
        return () => controller.abort();
    }, [value, store, valueInit])


    return [value, setValue, valueInit];
}


export function useTimeCounter(delayMs: number) {
    const [counter, setCounter] = useState<number>(0);

    useEffect(() => {
        const interval = setInterval(() => {
            setCounter((counter) => counter + 1)
        }, delayMs)

        return () => {
            clearInterval(interval);
        }
    }, [])

    return [counter];
}


export function formatRelativeTime(timestamp) {
    const now = Date.now();
    // Calculate the difference in seconds
    const diffInSeconds = Math.floor((now - timestamp) / 1000);

    // If the difference is 0, negative (due to clock drift), or less than a minute
    if (diffInSeconds <= 0) {
        return "0s ago";
    }
    if (diffInSeconds < 60) {
        return `${diffInSeconds}s ago`;
    }

    // Convert to minutes
    const diffInMinutes = Math.floor(diffInSeconds / 60);
    if (diffInMinutes < 60) {
        return `${diffInMinutes}m ago`;
    }

    // Convert to hours
    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours < 24) {
        return `${diffInHours}h ago`;
    }

    // Convert to days
    const diffInDays = Math.floor(diffInHours / 24);
    return `${diffInDays}d ago`;
}

export function removeDuplicates<T>(array: T[], keys: keyof T | (keyof T)[]): T[] {
    const seen = new Set<string>();

    // Normalize keys to an array so we don't have to check inside the loop
    const keyList = Array.isArray(keys) ? keys : [keys];

    return array.filter((item) => {
        // Create a unique composite key for the current object
        // Using '\0' (null character) as a separator prevents accidental collisions
        const compositeKey = keyList.map((k) => item[k]).join('\0');

        // If we've seen this key combination before, filter it out
        if (seen.has(compositeKey)) {
            return false;
        }

        // Otherwise, mark it as seen and keep it
        seen.add(compositeKey);
        return true;
    });
}


export async function getMe(cookie: string) {
    console.log('fetch');
    try {
        const res = await fetch(`${BASE_URL}/auth/user`, { headers: { ...HEADERS, Cookie: cookie } });
        console.log(res.ok);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
    } catch (error) {
        console.error(error);
        throw error;
    }
}

export async function getMyGroups(cookie: string, uid: string): Promise<Group[]> {
    const res = await fetch(`${BASE_URL}/users/${uid}/groups?n=100`, { headers: { ...HEADERS, Cookie: cookie } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<Group[]>;
}

export async function getUserGroups(cookie: string, uid: string): Promise<{ groups: any[], isPrivate: boolean }> {
    try {
        const res = await fetch(`${BASE_URL}/users/${uid}/groups?n=100`, { headers: { ...HEADERS, Cookie: cookie } });
        if (res.status === 200) {
            const data = await res.json() as any[];
            return { groups: data, isPrivate: false };
        }
        if (res.status === 403) return { groups: [], isPrivate: true };
        return { groups: [], isPrivate: false };
    } catch {
        return { groups: [], isPrivate: false };
    }
}

export interface FriendStatus {
    isFriend: boolean;
    outgoingRequest: boolean;
    incomingRequest: boolean;
}

export async function getFriendStatus(cookie: string, uid: string): Promise<FriendStatus> {
    const defaultStatus: FriendStatus = { isFriend: false, outgoingRequest: false, incomingRequest: false };

    try {
        const res = await fetch(`${BASE_URL}/user/${uid}/friendStatus`, { 
            headers: { ...HEADERS, Cookie: cookie } 
        });

        if (res.status === 200) {
            const data = await res.json() as FriendStatus;
            return {
                isFriend: data.isFriend ?? false,
                outgoingRequest: data.outgoingRequest ?? false,
                incomingRequest: data.incomingRequest ?? false
            };
        }

        // Если нет доступа (например, токен истек или неверный uid)
        return defaultStatus;
    } catch (error) {
        // Логируем ошибку при необходимости и возвращаем дефолтный статус
        console.error("Ошибка при проверке статуса друга:", error);
        return defaultStatus;
    }
}

export async function inviteUserToGroup(cookie: string, groupId: string, userId: string): Promise<{ success: boolean, error?: string }> {
    try {
        const url = `${BASE_URL}/groups/${groupId}/invites`;
        const body = { userId: userId, confirmOverrideBlock: true };

        const res = await fetch(url, {
            method: 'POST',
            headers: { ...HEADERS, Cookie: cookie, 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });

        if (res.status === 200) return { success: true };

        const errorDetails = await res.text();
        return { success: false, error: `HTTP ${res.status}: ${errorDetails}` };
    } catch (e: any) {
        return { success: false, error: `Исключение: ${e.message}` };
    }
}