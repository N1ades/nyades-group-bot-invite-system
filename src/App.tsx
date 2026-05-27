// src/App.tsx
import { useState, useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { load, Store } from '@tauri-apps/plugin-store';

import { getMe, getMyGroups, getUserGroups, inviteUserToGroup, Group, UserGroup, User, removeDuplicates, cutAborted, formatRelativeTime, UsersGroupInvite, useStoredState, UsersGroupFetchTimestamps, createSeededRandom, useTimeCounter, FriendStatus, getFriendStatus } from './api';

export default function App() {
    const [status, setStatus] = useState<string>('Инициализация...');

    const [cookie, setCookie] = useState<string>();
    const [instance, setInstance] = useState<{ instanceId: string, players: { [uid: string]: string } }>();

    const [me, setMe] = useState<{ id: string; displayName: string }>();
    const [myGroups, setMyGroups] = useState<Group[]>();


    const [store, setStore] = useState<Store>();


    useEffect(() => {
        const controller = new AbortController();
        load('store.json', { autoSave: false, defaults: { usersGroups: [] } })
            .then(cutAborted(controller.signal))
            .then(setStore);
        return () => controller.abort();
    }, []);


    const [selectedGroup, setSelectedGroup] = useStoredState<string>(store, "selectedGroup");
    const [selectedUser, setSelectedUser] = useStoredState<string>(store, "selectedUser");

    const [usersGroups, setUsersGroups, usersGroupsReady] = useStoredState<UserGroup[]>(store, "usersGroups", []);
    // const [users, setUsers, usersReady] = useStoredState<User[]>(store, "users", []);
    const [groups, setGroups, groupsReady] = useStoredState<Group[]>(store, "groups", []);
    const [usersGroupsInvites, setUsersGroupsInvites] = useStoredState<UsersGroupInvite[]>(store, "usersGroupsInvites", []);

    const [usersGroupFetchTimestamps, setUsersGroupFetchTimestamps, usersGroupFetchTimestampsReady] = useStoredState<UsersGroupFetchTimestamps>(store, "usersGroupFetchTimestamps", {});


    useEffect(() => {
        const controller = new AbortController();

        setStatus('Загружаю cookies из VRCX...');
        invoke<string>('get_vrcx_cookies')
            .then(cutAborted(controller.signal))
            .then(setCookie);

        return () => controller.abort();
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        if (!cookie) return;
        setStatus('Подключаюсь к API...');

        getMe(cookie)
            .then(cutAborted(controller.signal))
            .then(setMe);

        return () => controller.abort();
    }, [cookie]);


    useEffect(() => {
        if (!me) return;
        setStatus('Профиль загружен.');
    }, [me]);


    useEffect(() => {
        const controller = new AbortController();

        if (!me) return;
        if (!cookie) return;
        getMyGroups(cookie, me?.id)
            .then(cutAborted(controller.signal))
            .then(setMyGroups)
            .catch(setStatus);

        return () => controller.abort();
    }, [me, cookie]);


    useEffect(() => {
        if (!myGroups) return;
        setStatus('Свои группы загружены.');
    }, [myGroups]);


    const [instanceUpdateCounter] = useTimeCounter(1000 * 10);
    useEffect(() => {
        const controller = new AbortController();
        invoke<{ instanceId: string, players: { [uid: string]: string } }>('get_current_instance_players')
            .then(cutAborted(controller.signal))
            .then(setInstance)
        return () => controller.abort();
    }, [instanceUpdateCounter]);


    useEffect(() => {
        console.log('status:', status);

    }, [status])

    const [instanceUsers, setInstanceUsers] = useState<User[]>([]);

    useEffect(() => {
        console.log('Обновление инстанса ');

        if (!instance) return;
        const newUsers = Object.entries(instance.players).map(([userId, name]) => ({ userId, name, timestamp: new Date().getTime() }));
        setInstanceUsers(() => newUsers);

        setStatus('Пользователи загружены.');
    }, [instance]);


    const usersGroupsRef = useRef(usersGroups);
    usersGroupsRef.current = usersGroups;

    const usersGroupFetchTimestampsRef = useRef(usersGroupFetchTimestamps);
    usersGroupFetchTimestampsRef.current = usersGroupFetchTimestamps;

    const [instanceUpdateLock, setInstanceUpdateLock] = useState<boolean>(false);
    const instanceUpdateLockRef = useRef(instanceUpdateLock);
    instanceUpdateLockRef.current = instanceUpdateLock;

    useEffect(() => {
        const controller = new AbortController();
        if (!instanceUsers) return;
        if (!cookie) return;
        if (!groupsReady) return;
        if (!usersGroupsReady) return;
        if (!usersGroupFetchTimestampsReady) return;
        if (instanceUpdateLockRef.current) {
            console.log("skiplocked");
            return;
        }

        setInstanceUpdateLock(true);

        (async () => {

            let skip = 0;
            let current = 1;

            for (const user of instanceUsers) {
                setStatus(`Проверяю ${current}/${instanceUsers.length}: ${user.name}...\nПропущено ${skip}`);
                current++;

                if (usersGroupFetchTimestampsRef.current[user.userId] && usersGroupFetchTimestampsRef.current[user.userId] > new Date().getTime() - 1000 * 60 * 15) {
                    skip++;
                    continue;
                }
                await new Promise((resolve) => setTimeout(resolve, 300))
                if (controller.signal.aborted) { break };

                const { groups } = await getUserGroups(cookie, user.userId)
                if (controller.signal.aborted) { break };

                setUsersGroups((usersGroups) => {
                    return removeDuplicates([
                        ...usersGroups,
                        ...groups.map((group) => ({ userId: user.userId, groupId: group.groupId, timestamp: new Date().getTime() }))], ['groupId', "userId"])
                })

                setGroups((_groups) => {
                    const rd = removeDuplicates([..._groups, ...groups], ['groupId'])
                    return rd
                })

                setUsersGroupFetchTimestamps((usersGroupFetchTimestamps) => {
                    const newObj = usersGroupFetchTimestamps ? { ...usersGroupFetchTimestamps } : {};
                    newObj[user.userId] = new Date().getTime();
                    return newObj;
                })
            }

            setStatus(`Группы пользователей обновлены.`);
            setInstanceUpdateLock(false);
        })()

        return () => {
            controller.abort();
        }
    }, [instanceUsers, cookie, groupsReady, usersGroupsReady, usersGroupFetchTimestampsReady]);


    const [selectedUserGroups, setSelectedUserGroups] = useState<any[]>([]);
    useEffect(() => {
        if (!selectedUser) return
        if (!groups) return
        if (!usersGroups) return

        setSelectedUserGroups(usersGroups
            .filter(({ userId }) => userId === selectedUser)
            .map(({ groupId }) => ({ groupId, name: groups.find(({ groupId: _groupId }) => groupId === _groupId)?.name ?? groupId }))
        )
    }, [selectedUser, groups, usersGroups])

    const isUserToBeInvited = (userId) => {
        return usersGroupFetchTimestampsRef.current[userId] < new Date().getTime() - 1000 * 60 * 3 - 1000 * 60 * 2 * createSeededRandom(userId)();
    }

    const [usersNotInGroup, setUsersNotInGroup] = useState<User[]>([]);
    useEffect(() => {
        if (!instanceUsers) return
        if (!usersGroups) return

        setUsersNotInGroup(
            instanceUsers
                .filter(({ userId }) =>
                    !usersGroupsInvites.find(({ userId: _userId, groupId: _groupId }) => (userId === _userId) && (selectedGroup === _groupId)) &&
                    !usersGroups.find(({ userId: _userId, groupId: _groupId }) => (userId === _userId) && (selectedGroup === _groupId)))
                .map(({ userId, name, timestamp }) => ({
                    userId,
                    groupFetchTimestamp: usersGroupFetchTimestamps[userId],
                    name,
                    timestamp,
                    toBeInvited: isUserToBeInvited(userId) // 10 +-5 minutes from update(join)
                }))
        )
    }, [instanceUsers, usersGroups, selectedGroup, usersGroupsInvites, usersGroupFetchTimestamps])

    const [usersInGroup, setUsersInGroup] = useState<any[]>([]);
    useEffect(() => {
        if (!instanceUsers) return
        if (!usersGroups) return
        if (!selectedGroup) {
            setUsersInGroup([]);
            return
        }
        setUsersInGroup(() =>
            instanceUsers
                .filter(({ userId }) => usersGroups.find(({ userId: _userId, groupId }) => selectedGroup === groupId && userId === _userId))
                .map(({ userId, name, timestamp }) => ({
                    userId,
                    groupFetchTimestamp: usersGroupFetchTimestamps[userId],
                    name,
                    timestamp,
                }))
        )
    }, [instanceUsers, usersGroups, selectedGroup, usersGroupFetchTimestamps])

    const [usersNotInGroupInvited, setUsersNotInGroupInvited] = useState<any[]>([]);
    useEffect(() => {
        if (!instanceUsers || !usersGroupsInvites || !selectedGroup) {
            setUsersNotInGroupInvited([]);
            return
        }

        setUsersNotInGroupInvited(
            instanceUsers
                .filter(({ userId }) => usersGroupsInvites.find(({ userId: _userId, groupId: _groupId }) => (userId === _userId) && (selectedGroup === _groupId)))
                .map(({ userId, name, timestamp }) => ({
                    inviteTimestamp: usersGroupsInvites.find(({ userId: _userId, groupId: _groupId }) => (userId === _userId) && (selectedGroup === _groupId))?.timestamp,
                    userId,
                    name,
                    timestamp,
                    groupFetchTimestamp: usersGroupFetchTimestamps[userId],
                }))
        )
    }, [instanceUsers, selectedGroup, usersGroupsInvites, usersGroupFetchTimestamps])

    const [selectedUserName, setSelectedUserName] = useState<string>();
    useEffect(() => {
        if (!selectedUser) {
            setSelectedUserName("-")
            return
        }
        const user = instanceUsers.find(({ userId }) => userId === selectedUser);

        setSelectedUserName(user?.name ?? selectedUser)
    }, [selectedUser, instanceUsers])

    const [selectedGroupName, setSelectedGroupName] = useState<string>();
    useEffect(() => {
        if (!selectedGroup) {
            setSelectedGroupName("-")
            return
        }
        setSelectedGroupName(groups.find(({ groupId }) => groupId === selectedGroup)?.name ?? selectedGroup)
    }, [selectedGroup, groups])



    const [inviteAutomatically, setInviteAutomatically] = useState<boolean>(false);
    const [inviting, setInviting] = useState<boolean>(false);
    const invitingRef = useRef(inviting);
    invitingRef.current = inviting;


    const [friends, setFriends, friendsReady] = useStoredState<{ [userid: string]: FriendStatus }>(store, "friends", {});
    const friendsRef = useRef(friends);
    friendsRef.current = friends;

    const [inviteUpdateCounter] = useTimeCounter(1000 * 20);
    useEffect(() => {
        console.log("Проверка приглашений");
        const controller = new AbortController();
        if (!cookie) return;
        if (!selectedGroup) return;
        if (!usersNotInGroup) return;
        if (!inviteAutomatically) return;
        if (!friendsReady) return;
        if (invitingRef.current) return;

        setInviting(true);

        (async () => {
            try {
                for (const user of usersNotInGroup) {

                    if (friendsRef.current[user.userId]?.isFriend) {
                        console.log('skip friend', user.name);
                        continue
                    } else if (friendsRef.current[user.userId] === undefined) {
                        const friendStatus = await getFriendStatus(cookie, user.userId)
                        if (controller.signal.aborted) { break };
                        setFriends((friends) => ({ ...friends, [user.userId]: friendStatus }))
                    }


                    if (!isUserToBeInvited(user.userId)) {
                        console.log('skip soon', user.name);
                        continue
                    }

                    await new Promise((resolve) => setTimeout(resolve, 400))
                    if (controller.signal.aborted) { break };

                    setStatus(`Приглашаем ${user.name}...`)
                    // await handleInvite(user.userId, selectedGroup);

                    //await inviteUserToGroup(cookie, selectedGroup, user.userId);



                    const result = await inviteUserToGroup(cookie, selectedGroup, user.userId);
                    if (result.success) {
                        console.log('Успешно');
                        setStatus(`Приглашен ${user.name}`)
                    } else {
                        console.log('Ошибка');

                        console.error(result);
                        setStatus(`Ошибка ${user.name}`)
                    }

                    if (result.error?.includes("429")) {
                        setStatus("Пауза 5 минут: Слишком много запросов")
                        await new Promise((resolve) => setTimeout(resolve, 1000 * 60 * 5))
                        break
                    }

                    setUsersGroupsInvites((usersGroupsInvites) => [...usersGroupsInvites,
                    {
                        userId: user.userId,
                        groupId: selectedGroup,
                        timestamp: new Date().getTime(),
                        success: result.success,
                        error: result.error
                    }])
                }

            } catch (error) {
                console.error(error);
            } finally {
                setInviting(false);
            }
        })()


        return () => controller.abort();

    }, [inviteUpdateCounter, cookie, selectedGroup, usersNotInGroup, inviteAutomatically, friendsReady])


    async function handleInviteButtonClick() {
        if (!cookie) {
            return
        }
        if (!selectedUser) {
            return
        }
        if (!selectedGroup) {
            return
        }

        const result = await inviteUserToGroup(cookie, selectedGroup, selectedUser);
        if (result.success) {
            console.log('Успешно');
            setStatus(`Приглашен ${selectedUserName}`)
        } else {
            console.log('Ошибка');

            console.error(result);
            setStatus(`Ошибка ${selectedUserName} ${result?.error}`)
            return
        }

        if (result.error?.includes("429")) {
            setStatus("Слишком много запросов")
            await new Promise((resolve) => setTimeout(resolve, 1000 * 60 * 5))
            return
        }

        setUsersGroupsInvites((usersGroupsInvites) => [...usersGroupsInvites,
        {
            userId: selectedUser,
            groupId: selectedGroup,
            timestamp: new Date().getTime(),
            success: result.success,
            error: result.error
        }])
    }


    return (
        <div style={{
            display: 'flex',
            flexDirection: 'column',
            height: '100vh',
            width: '100%',
            fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            backgroundColor: '#0F1115',
            color: '#E2E8F0',
            overflow: 'hidden',
            boxSizing: 'border-box'
        }}>
            <style>{`
                ::-webkit-scrollbar { width: 6px; height: 6px; }
                ::-webkit-scrollbar-track { background: transparent; }
                ::-webkit-scrollbar-thumb { background: #22252A; border-radius: 20px; }
                ::-webkit-scrollbar-thumb:hover { background: #31353F; }

                /* Индивидуальные ховеры под каждую тему */
                .item-group { transition: all 0.15s ease; color: #96A2B3; }
                .item-group:hover { background: rgba(96, 165, 250, 0.15) !important; color: #60A5FA !important; }
                
                .item-invite { transition: all 0.15s ease; color: #96A2B3; }
                .item-invite:hover { background: rgba(255, 255, 255, 0.08) !important; color: #FFFFFF !important; }
                .item-invite-active:hover { background: #2E333F !important; }

                .item-info:hover { background: rgba(129, 140, 248, 0.1) !important; color: #FFFFFF !important; }
                .item-pending:hover { background: rgba(251, 191, 36, 0.1) !important; color: #FFFFFF !important; }
                .item-success:hover { background: rgba(52, 211, 153, 0.1) !important; color: #FFFFFF !important; }
                .btn-scan:disabled{opacity:0.5};
                .btn-scan { transition: all 0.2s ease; }
                .btn-scan:hover { background: #31353F !important; border-color: #454A57 !important; }
                html, body { padding:0; margin:0; }
            `}</style>

            {/* Шапка */}
            <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '24px',
                borderBottom: '1px solid #16181D',
                flexShrink: 0,
                gap: '24px' /* Отступ между текстовым блоком и блоком кнопок при сужении */
            }}>
                <div>
                    <h1 style={{ fontWeight: 600, letterSpacing: '-0.5px', color: '#FFFFFF', margin: '0 0 4px 0', fontSize: '24px', whiteSpace: 'nowrap' }}>VRChat Groups</h1>
                    <div style={{ display: 'flex', flexDirection: "column", gap: '8px', alignItems: 'flex-start' }}>
                        <p style={{ color: '#8B949E', fontSize: '14px', height: "19px", margin: 0, whiteSpace: 'nowrap' }}>
                            👤 {me?.displayName ? `${me?.displayName} (${me?.id})` : 'Загрузка...'}
                        </p>

                        <p style={{ color: '#8B949E', fontSize: '14px', height: "19px", margin: 0, whiteSpace: 'nowrap' }}>
                            • &nbsp;Инстанс: <span style={{ color: '#E2E8F0' }}>{instance?.instanceId ?? 'не определён (зайди в мир)'}</span>
                        </p>

                        <p style={{ color: '#8B949E', fontSize: '14px', height: "19px", margin: 0, whiteSpace: "nowrap", position: "relative", overflow: "hidden" }}>
                            • &nbsp;Статус: <span style={{ color: '#E2E8F0' }}>{status}</span>
                        </p>

                        <p style={{ color: '#8B949E', fontSize: '14px', height: "19px", margin: 0, whiteSpace: 'nowrap' }}>
                            • &nbsp;Выбранная Группа: <span style={{ color: '#E2E8F0' }}>{selectedGroupName || 'не выбрана'}</span>
                        </p>

                        <p style={{ color: '#8B949E', fontSize: '14px', height: "19px", margin: 0, whiteSpace: 'nowrap' }}>
                            • &nbsp;Выбранный Пользователь: <span style={{ color: '#E2E8F0' }}>{selectedUserName || 'не выбран'}</span>
                        </p>
                    </div>
                </div>

                {/* Контейнер для кнопок: теперь они друг над другом */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'stretch', flexShrink: 0 }}>
                    {/* Кнопка: Пригласить */}
                    <button
                        disabled={inviting}
                        onClick={handleInviteButtonClick}
                        className="btn-scan"
                        style={{
                            padding: '10px 20px',
                            borderRadius: '8px',
                            background: '#1F222A',
                            color: '#FFFFFF',
                            border: '1px solid #2D3139',
                            cursor: 'pointer',
                            fontWeight: 500,
                            fontSize: '14px',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
                            transition: 'all 0.2s ease',
                            whiteSpace: 'nowrap' /* Запрет переноса текста внутри кнопки */
                        }}
                    >
                        Пригласить выбранного
                    </button>

                    {/* Кнопка-Тоггл (Автоматически) */}
                    <button
                        onClick={() => setInviteAutomatically(val => !val)}
                        style={{
                            padding: '10px 20px',
                            borderRadius: '8px',
                            background: inviteAutomatically ? '#7A1A1A' : '#1F222A',
                            border: inviteAutomatically ? '1px solid #E53E3E' : '1px solid #2D3139',
                            color: '#FFFFFF',
                            cursor: 'pointer',
                            fontWeight: 500,
                            fontSize: '14px',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
                            transition: 'all 0.2s ease',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center', /* Центрируем контент внутри кнопки */
                            gap: '8px',
                            whiteSpace: 'nowrap' /* Запрет переноса текста внутри кнопки */
                        }}
                    >
                        <span>Приглашать автоматически</span>
                        <span style={{
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            background: inviteAutomatically ? '#FF8585' : '#4A5568',
                            display: 'inline-block',
                            transition: 'background 0.2s ease',
                            flexShrink: 0 /* Чтобы точка не сжималась */
                        }} />
                    </button>
                </div>
            </div>

            {/* Контейнер для колонок */}
            <div style={{
                display: 'flex',
                flexDirection: 'row',
                flexWrap: 'nowrap',
                overflowX: 'auto',
                flex: 1,
                padding: '20px',
                gap: '16px',
                boxSizing: 'border-box',
                background: '#090A0C'
            }}>

                {/* 1. ВЫБОР ГРУППЫ — Нордический синий акцент */}
                <div style={{ flex: '1 0 260px', maxWidth: '320px', background: 'linear-gradient(180deg, #111622 0%, #0E1118 100%)', padding: '20px', borderRadius: '14px', border: '1px solid #1A2333', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <h4 style={{ margin: '0 0 16px 0', color: '#60A5FA', fontWeight: 600, fontSize: '14px', letterSpacing: '0.3px', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: '#60A5FA' }}></span>
                        📂 Мои Группы
                    </h4>
                    <ul style={{ listStyle: 'none', padding: 0, margin: 0, overflowY: 'auto', flex: 1 }}>
                        {myGroups?.map(g => {
                            const isActive = selectedGroup === g.groupId;
                            return (
                                <li
                                    key={g.groupId}
                                    onClick={() => setSelectedGroup(g.groupId)}
                                    className={isActive ? "hover-item-active" : "item-group"}
                                    style={{
                                        padding: '12px 14px',
                                        marginBottom: '6px',
                                        borderRadius: '8px',
                                        cursor: 'pointer',
                                        fontSize: '14px',
                                        background: isActive ? '#1D2E4A' : 'transparent',
                                        color: isActive ? '#60A5FA' : '#96A2B3',
                                        border: isActive ? '1px solid #254273' : '1px solid transparent',
                                        fontWeight: isActive ? 500 : 400
                                    }}
                                >
                                    {g.name}
                                </li>
                            );
                        })}
                    </ul>
                </div>

                <div style={{ flex: '1 0 260px', background: '#13151A', padding: '20px', borderRadius: '14px', border: '1px solid #1E222B', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <h4 style={{ margin: '0 0 16px 0', color: '#E2E8F0', fontWeight: 600, fontSize: '14px', letterSpacing: '0.3px', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: '#9CA3AF' }}></span>
                        ✉️ не в группе ({usersNotInGroup.length})
                    </h4>
                    <ul style={{ listStyle: 'none', padding: 0, margin: 0, overflowY: 'auto', flex: 1 }}>
                        {usersNotInGroup.map(({ userId, name, groupFetchTimestamp, toBeInvited }) => {
                            const isSelected = selectedUser === userId;
                            return (
                                <li
                                    key={userId}
                                    onClick={() => setSelectedUser(userId)}
                                    className={isSelected ? "hover-user-active" : "item-invite"}
                                    style={{
                                        padding: '12px 14px',
                                        marginBottom: '6px',
                                        borderRadius: '8px',
                                        cursor: 'pointer',
                                        fontSize: '14px',
                                        background: isSelected ? '#222630' : '#1A1D24',
                                        color: isSelected ? '#FFFFFF' : '#96A2B3',
                                        border: '1px solid',
                                        borderColor: isSelected ? '#3B4252' : '#232730',
                                        // outline:"1px solid red"
                                        fontWeight: "bold"
                                    }}
                                >
                                    {name} ({formatRelativeTime(groupFetchTimestamp)}) {toBeInvited ? "⏳" : "🛑"}
                                </li>
                            );
                        })}
                    </ul>
                </div>


                <div style={{ flex: '1 0 260px', background: '#13151A', padding: '20px', borderRadius: '14px', border: '1px solid #1E222B', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <h4 style={{ margin: '0 0 16px 0', color: '#E2E8F0', fontWeight: 600, fontSize: '14px', letterSpacing: '0.3px', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: '#9CA3AF' }}></span>
                        ⏳ Приглашены  ({usersNotInGroupInvited.length})
                    </h4>
                    <ul style={{ listStyle: 'none', padding: 0, margin: 0, overflowY: 'auto', flex: 1 }}>
                        {usersNotInGroupInvited.map(({ userId, name, inviteTimestamp, groupFetchTimestamp }) => {
                            const isSelected = selectedUser === userId;
                            return (
                                <li
                                    key={userId}
                                    onClick={() => setSelectedUser(userId)}
                                    className={isSelected ? "hover-user-active" : "item-invite"}
                                    style={{
                                        padding: '12px 14px',
                                        marginBottom: '6px',
                                        borderRadius: '8px',
                                        cursor: 'pointer',
                                        fontSize: '14px',
                                        background: isSelected ? '#222630' : '#1A1D24',
                                        color: isSelected ? '#FFFFFF' : '#96A2B3',
                                        border: '1px solid',
                                        borderColor: isSelected ? '#3B4252' : '#232730',
                                        // outline:"1px solid red"
                                        fontWeight: "bold"
                                    }}
                                >
                                    ({formatRelativeTime(inviteTimestamp)}) {name} ({formatRelativeTime(groupFetchTimestamp)})
                                </li>
                            );
                        })}
                    </ul>
                </div>


                <div style={{ flex: '1 0 260px', background: '#13151A', padding: '20px', borderRadius: '14px', border: '1px solid #1E222B', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <h4 style={{ margin: '0 0 16px 0', color: '#E2E8F0', fontWeight: 600, fontSize: '14px', letterSpacing: '0.3px', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: '#9CA3AF' }}></span>
                        ✅ В группе  ({usersInGroup.length})
                    </h4>
                    <ul style={{ listStyle: 'none', padding: 0, margin: 0, overflowY: 'auto', flex: 1 }}>
                        {usersInGroup.map(({ userId, name }) => {
                            const isSelected = selectedUser === userId;
                            return (
                                <li
                                    key={userId}
                                    onClick={() => setSelectedUser(userId)}
                                    className={isSelected ? "hover-user-active" : "item-invite"}
                                    style={{
                                        padding: '12px 14px',
                                        marginBottom: '6px',
                                        borderRadius: '8px',
                                        cursor: 'pointer',
                                        fontSize: '14px',
                                        background: isSelected ? '#222630' : '#1A1D24',
                                        color: isSelected ? '#FFFFFF' : '#96A2B3',
                                        border: '1px solid',
                                        borderColor: isSelected ? '#3B4252' : '#232730',
                                        // outline:"1px solid red"
                                        fontWeight: "bold"
                                    }}
                                >
                                    {name}
                                </li>
                            );
                        })}
                    </ul>
                </div>

                {/* 1. ВЫБОР ГРУППЫ — Нордический синий акцент */}
                <div style={{ flex: '1 0 260px', maxWidth: '320px', background: 'linear-gradient(180deg, #111622 0%, #0E1118 100%)', padding: '20px', borderRadius: '14px', border: '1px solid #1A2333', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <h4 style={{ margin: '0 0 16px 0', color: '#60A5FA', fontWeight: 600, fontSize: '14px', letterSpacing: '0.3px', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: '#60A5FA' }}></span>
                        🔍 Группы игрока
                    </h4>
                    <ul style={{ listStyle: 'none', padding: 0, margin: 0, overflowY: 'auto', flex: 1 }}>
                        {selectedUserGroups?.map(g => {
                            const isActive = selectedGroup === g.groupId;
                            return (
                                <li
                                    key={g.groupId}
                                    onClick={() => setSelectedGroup(g.groupId)}
                                    className={isActive ? "hover-item-active" : "item-group"}
                                    style={{
                                        padding: '12px 14px',
                                        marginBottom: '6px',
                                        borderRadius: '8px',
                                        cursor: 'pointer',
                                        fontSize: '14px',
                                        background: isActive ? '#1D2E4A' : 'transparent',
                                        color: isActive ? '#60A5FA' : '#96A2B3',
                                        border: isActive ? '1px solid #254273' : '1px solid transparent',
                                        fontWeight: isActive ? 500 : 400
                                    }}
                                >
                                    {g.name}
                                </li>
                            );
                        })}
                    </ul>
                </div>

            </div>
        </div>
    );
}