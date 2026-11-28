const {
    eventSource,
    event_types,
    getCurrentChatId,
    renameChat,
    getRequestHeaders,
    openGroupChat,
    openCharacterChat,
    executeSlashCommandsWithOptions,
    Popup,
    extensionSettings,
    saveSettingsDebounced,
} = SillyTavern.getContext();
import { addJQueryHighlight } from './jquery-highlight.js';
import { getPastCharacterChats, animation_duration, animation_easing, getGeneratingApi } from '../../../../script.js';
import { debounce, timestampToMoment, uuidv4, waitUntilCondition } from '../../../utils.js';
import { debounce_timeout } from '../../../constants.js';
import { t } from '../../../i18n.js';

const movingDivs = /** @type {HTMLDivElement} */ (document.getElementById('movingDivs'));
const sheld = /** @type {HTMLDivElement} */ (document.getElementById('sheld'));
const chat = /** @type {HTMLDivElement} */ (document.getElementById('chat'));
const draggableTemplate = /** @type {HTMLTemplateElement} */ (document.getElementById('generic_draggable_template'));
const apiBlock = /** @type {HTMLDivElement} */ (document.getElementById('rm_api_block'));

const topBar = document.createElement('div');
const chatName = document.createElement('select');
const searchInput = document.createElement('input');
const connectionProfiles = document.createElement('div');
const connectionProfilesStatus = document.createElement('div');
const connectionProfilesSelect = document.createElement('select');
const connectionProfilesIcon = document.createElement('img');
const sortOrderButton = document.createElement('div');
const sortOrderIcon = document.createElement('i');
const sortOrderSelect = document.createElement('select');

const SETTINGS_KEY = 'topInfoBar';

/**
 * @typedef {'name_asc'|'name_desc'|'created_desc'|'created_asc'|'activity_desc'|'activity_asc'} SortOrder
 */

/**
 * Available sort orders for chat lists.
 * @type {{ value: SortOrder, label: string, icon: string, usesActivity: boolean }[]}
 */
const sortOrders = [
    { value: 'name_asc', label: t`Name (A-Z)`, icon: 'fa-arrow-down-a-z', usesActivity: false },
    { value: 'name_desc', label: t`Name (Z-A)`, icon: 'fa-arrow-down-z-a', usesActivity: false },
    { value: 'created_desc', label: t`Newest to oldest`, icon: 'fa-arrow-down-9-1', usesActivity: false },
    { value: 'created_asc', label: t`Oldest to newest`, icon: 'fa-arrow-down-1-9', usesActivity: false },
    { value: 'activity_desc', label: t`Latest activity`, icon: 'fa-clock-rotate-left', usesActivity: true },
    { value: 'activity_asc', label: t`Oldest activity`, icon: 'fa-clock', usesActivity: true },
];

const defaultSettings = Object.freeze({
    /** @type {SortOrder} Sort order of the chat name dropdown in the top bar */
    chatListSortOrder: 'name_asc',
    /** @type {SortOrder} Sort order of the chats sidebar */
    sideBarSortOrder: 'activity_desc',
});

/**
 * Gets the extension settings, initializing missing values with defaults.
 * @returns {typeof defaultSettings}
 */
function getSettings() {
    if (!extensionSettings[SETTINGS_KEY] || typeof extensionSettings[SETTINGS_KEY] !== 'object') {
        extensionSettings[SETTINGS_KEY] = {};
    }

    const settings = extensionSettings[SETTINGS_KEY];

    for (const [key, value] of Object.entries(defaultSettings)) {
        if (!sortOrders.some(x => x.value === settings[key])) {
            settings[key] = value;
        }
    }

    return settings;
}

/**
 * Gets the sort order definition by its value.
 * @param {string} value Sort order value
 * @returns {typeof sortOrders[number]} Sort order definition
 */
function getSortOrder(value) {
    return sortOrders.find(x => x.value === value) ?? sortOrders[0];
}

/**
 * Parses the creation date from a chat file name.
 * SillyTavern doesn't store the creation date of a chat, but default chat names
 * (as well as branches and checkpoints) end with a timestamp of when they were created,
 * e.g. "Seraphina - 2025-08-08@12h34m56s789ms" or "Seraphina - 2023-5-12 @14h 30m 20s".
 * @param {string} fileName Chat file name
 * @returns {number|null} Unix timestamp in milliseconds, or null if the name has no timestamp
 */
function getChatCreationDate(fileName) {
    const match = /(\d{4})-(\d{1,2})-(\d{1,2})\s*@\s*(\d{1,2})h\s*(\d{1,2})m\s*(\d{1,2})s(?:\s*(\d{1,3})ms)?/.exec(String(fileName));

    if (!match) {
        return null;
    }

    const [year, month, day, hour, minute, second, millisecond] = match.slice(1).map(x => Number(x ?? 0));
    const date = new Date(year, month - 1, day, hour, minute, second, millisecond);
    const timestamp = date.getTime();
    return Number.isNaN(timestamp) ? null : timestamp;
}

/**
 * Gets the last activity date of a chat.
 * @param {{ last_mes?: any }} chat Chat info
 * @returns {number|null} Unix timestamp in milliseconds, or null if unknown
 */
function getChatActivityDate(chat) {
    if (!chat || chat.last_mes === undefined || chat.last_mes === null || chat.last_mes === '') {
        return null;
    }

    const date = typeof chat.last_mes?.isValid === 'function' ? chat.last_mes : timestampToMoment(chat.last_mes);
    return date?.isValid() ? date.valueOf() : null;
}

/**
 * Sorts a list of chats in place according to the sort order.
 * Chats without a known date are placed at the end, sorted by name.
 * @template {{ file_name: string, last_mes?: any }} T
 * @param {T[]} chats List of chats
 * @param {SortOrder} sortOrder Sort order
 * @returns {T[]} Sorted list of chats
 */
function sortChats(chats, sortOrder) {
    const compareNames = (a, b) => String(a.file_name).localeCompare(String(b.file_name));

    const compareDates = (getDate, descending) => (a, b) => {
        const dateA = getDate(a);
        const dateB = getDate(b);

        if (dateA === null && dateB === null) {
            return compareNames(a, b);
        }
        if (dateA === null) {
            return 1;
        }
        if (dateB === null) {
            return -1;
        }
        if (dateA === dateB) {
            return compareNames(a, b);
        }

        return descending ? dateB - dateA : dateA - dateB;
    };

    const creationDate = (chat) => getChatCreationDate(chat.file_name);

    switch (sortOrder) {
        case 'name_desc':
            return chats.sort((a, b) => compareNames(b, a));
        case 'created_desc':
            return chats.sort(compareDates(creationDate, true));
        case 'created_asc':
            return chats.sort(compareDates(creationDate, false));
        case 'activity_desc':
            return chats.sort(compareDates(getChatActivityDate, true));
        case 'activity_asc':
            return chats.sort(compareDates(getChatActivityDate, false));
        case 'name_asc':
        default:
            return chats.sort(compareNames);
    }
}

/**
 * Normalizes chat info returned by the server.
 * @param {object} chat Chat info
 * @returns {object} Chat info with a clean file name and a moment for the last message date
 */
function prettifyChat(chat) {
    return {
        ...chat,
        last_mes: timestampToMoment(chat.last_mes),
        file_name: String(chat.file_name).replace('.jsonl', ''),
    };
}

const icons = [
    {
        id: 'extensionTopBarToggleSidebar',
        icon: 'fa-fw fa-solid fa-box-archive',
        position: 'left',
        title: t`Toggle sidebar`,
        onClick: onToggleSidebarClick,
    },
    {
        id: 'extensionTopBarToggleConnectionProfiles',
        icon: 'fa-fw fa-solid fa-plug',
        position: 'left',
        title: t`Show connection profiles`,
        isTemporaryAllowed: true,
        onClick: onToggleConnectionProfilesClick,
    },
    {
        id: 'extensionTopBarChatManager',
        icon: 'fa-fw fa-solid fa-address-book',
        position: 'right',
        title: t`View chat files`,
        isTemporaryAllowed: true,
        onClick: onChatManagerClick,
    },
    {
        id: 'extensionTopBarNewChat',
        icon: 'fa-fw fa-solid fa-comments',
        position: 'right',
        title: t`New chat`,
        isTemporaryAllowed: true,
        onClick: onNewChatClick,
    },
    {
        id: 'extensionTopBarRenameChat',
        icon: 'fa-fw fa-solid fa-edit',
        position: 'right',
        title: t`Rename chat`,
        onClick: onRenameChatClick,
    },
    {
        id: 'extensionTopBarDeleteChat',
        icon: 'fa-fw fa-solid fa-trash',
        position: 'right',
        title: t`Delete chat`,
        onClick: async () => {
            const confirm = await Popup.show.confirm(t`Are you sure?`);
            if (confirm) {
                await executeSlashCommandsWithOptions('/delchat');
            }
        },
    },
    {
        id: 'extensionTopBarCloseChat',
        icon: 'fa-fw fa-solid fa-times',
        position: 'right',
        title: t`Close chat`,
        isTemporaryAllowed: true,
        onClick: onCloseChatClick,
    },
];

function onChatManagerClick() {
    document.getElementById('option_select_chat')?.click();
}

function onCloseChatClick() {
    document.getElementById('option_close_chat')?.click();
}

function onNewChatClick() {
    document.getElementById('option_start_new_chat')?.click();
}

async function onRenameChatClick() {
    const currentChatName = getCurrentChatId();

    if (!currentChatName) {
        return;
    }

    const newChatName = await Popup.show.input(t`Enter new chat name`, null, currentChatName);

    if (!newChatName || newChatName === currentChatName) {
        return;
    }

    await renameChat(currentChatName, String(newChatName));
}

function patchSheldIfNeeded() {
    // Fun fact: sheld is a typo. It should be shell.
    // It was fixed in OG TAI long ago, but we still have it here.
    if (!sheld) {
        console.error('Sheld not found. Did you finally rename it?');
        return;
    }

    const computedStyle = getComputedStyle(sheld);
    // Alert: We're not in a version that switched sheld to flex yet.
    if (computedStyle.display === 'grid') {
        sheld.classList.add('flexPatch');
    }
}

function setChatName(name) {
    const isNotInChat = !name;
    chatName.innerHTML = '';
    const selectedOption = document.createElement('option');
    selectedOption.innerText = name || t`No chat selected`;
    selectedOption.selected = true;
    chatName.appendChild(selectedOption);
    chatName.disabled = true;

    icons.forEach(icon => {
        const iconElement = document.getElementById(icon.id);
        if (iconElement && !icon.isTemporaryAllowed) {
            iconElement.classList.toggle('not-in-chat', isNotInChat);
        }
    });

    if (!isNotInChat && typeof openGroupChat === 'function' && typeof openCharacterChat === 'function') {
        setTimeout(async () => {
            const settings = getSettings();
            const sortOrder = getSortOrder(settings.chatListSortOrder);
            const isSideBarVisible = !!document.getElementById('extensionSideBar')?.classList.contains('visible');

            // Detailed chat info is expensive to get, so only fetch it if it's actually needed.
            // If both the dropdown and the sidebar need it, fetch it once and share.
            const chatFiles = (sortOrder.usesActivity || isSideBarVisible) ? (await getChatFiles()).map(prettifyChat) : null;

            /** @type {{ file_name: string, last_mes?: any }[]} */
            const list = [];
            if (sortOrder.usesActivity && chatFiles?.length) {
                list.push(...chatFiles);
            } else {
                const context = SillyTavern.getContext();
                if (context.groupId) {
                    const group = context.groups.find(x => x.id == context.groupId);
                    if (group) {
                        list.push(...group.chats.map(x => ({ file_name: String(x) })));
                    }
                }
                else {
                    const characterAvatar = context.characters[context.characterId]?.avatar;
                    list.push(...(await getListOfCharacterChats(characterAvatar)).map(x => ({ file_name: x })));
                }
            }

            // Chat may have been switched while we were waiting
            if (getCurrentChatId() !== name) {
                return;
            }

            if (list.length > 0) {
                chatName.innerHTML = '';

                // Native selects open scrolled to the selected option, which would land somewhere in the middle
                // of the sorted list. Pin the current chat in its own group at the top instead, so the list opens
                // at the top and the rest of the chats follow in the chosen sort order.
                const currentGroup = document.createElement('optgroup');
                currentGroup.label = t`Current chat`;

                const currentOption = document.createElement('option');
                currentOption.innerText = name;
                currentOption.value = name;
                currentOption.selected = true;
                currentGroup.appendChild(currentOption);
                chatName.appendChild(currentGroup);

                const otherChats = sortChats(list.filter(x => x.file_name !== name), sortOrder.value);

                if (otherChats.length > 0) {
                    const otherGroup = document.createElement('optgroup');
                    otherGroup.label = `${t`Other chats`} – ${sortOrder.label}`;

                    for (const x of otherChats) {
                        const option = document.createElement('option');
                        option.innerText = x.file_name;
                        option.value = x.file_name;
                        otherGroup.appendChild(option);
                    }

                    chatName.appendChild(otherGroup);
                }

                chatName.disabled = false;
            }

            await populateSideBar(chatFiles);
        }, 0);
    }

    if (isNotInChat) {
        setTimeout(() => populateSideBar(), 0);
    }
}

/**
 * Get list of chat names for a character.
 * @param {string} avatar Avatar name of the character
 * @returns {Promise<string[]>} List of chat names
 */
async function getListOfCharacterChats(avatar) {
    try {
        const result = await fetch('/api/characters/chats', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({ avatar_url: avatar, simple: true }),
        });

        if (!result.ok) {
            return [];
        }

        const data = await result.json();
        return data.map(x => String(x.file_name).replace('.jsonl', ''));
    } catch (error) {
        console.error('Failed to get list of character chats', error);
        return [];
    }
}

/**
 * How long cached chat info is trusted before it's fetched again.
 * Catches changes made outside of this browser tab (other devices, tabs, or manual file edits).
 */
const CHAT_CACHE_TTL = 5 * 60 * 1000;

/** Maximum number of characters/groups to keep chat info cached for. */
const CHAT_CACHE_MAX_ENTRIES = 20;

/**
 * Detailed chat info (last message, message count, file size) cached per character or group.
 * Getting it requires the server to read every chat file in full, which is slow for large chat lists.
 * @type {Map<string, { timestamp: number, chats: Map<string, object> }>}
 */
const chatInfoCache = new Map();

/**
 * Chat info requests in progress, to avoid fetching the same data twice concurrently.
 * @type {Map<string, Promise<object[]>>}
 */
const chatInfoRequests = new Map();

/**
 * Gets the cache key for the currently open character or group.
 * @returns {string|null} Cache key, or null if no character or group is open
 */
function getChatCacheKey() {
    const context = SillyTavern.getContext();

    if (context.groupId) {
        return `group:${context.groupId}`;
    }

    if (context.characterId !== undefined) {
        const avatar = context.characters[context.characterId]?.avatar;
        return avatar ? `character:${avatar}` : null;
    }

    return null;
}

/**
 * Removes the file extension from a chat file name.
 * @param {string} fileName Chat file name
 * @returns {string} Chat name
 */
function getChatNameFromFile(fileName) {
    return String(fileName).replace('.jsonl', '');
}

/**
 * Gets detailed info for a single group chat.
 * @param {string} chatId Group chat ID
 * @returns {Promise<object|null>} Chat info, or null if it couldn't be fetched
 */
async function getGroupChatInfo(chatId) {
    try {
        const response = await fetch('/api/chats/group/info', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({ id: chatId }),
        });

        if (!response.ok) {
            return null;
        }

        const data = await response.json();
        return data?.file_name ? data : null;
    } catch (error) {
        console.error('Failed to get group chat info', error);
        return null;
    }
}

/**
 * Gets detailed info for all chats of the current character or group.
 * Results are cached and only fetched again if the list of chat files changed or the cache expired.
 * @returns {Promise<object[]>} List of chat info objects. Don't mutate them, they're shared with the cache.
 */
async function getChatFiles() {
    const chatId = getCurrentChatId();
    const cacheKey = getChatCacheKey();

    if (!chatId || !cacheKey) {
        return [];
    }

    if (chatInfoRequests.has(cacheKey)) {
        return chatInfoRequests.get(cacheKey);
    }

    const request = loadChatFiles(cacheKey).finally(() => chatInfoRequests.delete(cacheKey));
    chatInfoRequests.set(cacheKey, request);
    return request;
}

/**
 * Loads detailed chat info, using the cache where it's still valid.
 * @param {string} cacheKey Cache key of the current character or group
 * @returns {Promise<object[]>} List of chat info objects
 */
async function loadChatFiles(cacheKey) {
    const context = SillyTavern.getContext();
    const cached = chatInfoCache.get(cacheKey);
    const isFresh = !!cached && (Date.now() - cached.timestamp) < CHAT_CACHE_TTL;

    /** @type {Map<string, object>} */
    let chats = new Map();
    let timestamp = Date.now();

    if (context.groupId) {
        const group = context.groups.find(x => x.id == context.groupId);
        const chatIds = Array.isArray(group?.chats) ? group.chats.map(String) : [];

        // Group chats can be fetched one by one, so only fetch the ones that aren't cached yet
        for (const id of chatIds) {
            const info = (isFresh && cached.chats.get(id)) || await getGroupChatInfo(id);
            if (info) {
                chats.set(id, info);
            }
        }

        if (isFresh) {
            timestamp = cached.timestamp;
        }
    } else {
        // Listing the chat files is cheap. If the list didn't change (no chats were added, removed, or renamed),
        // the only chat that could have changed is the current one, which is kept up to date by message events.
        const avatar = context.characters[context.characterId]?.avatar;
        const fileNames = isFresh ? await getListOfCharacterChats(avatar) : [];
        const isListUnchanged = isFresh && fileNames.length === cached.chats.size && fileNames.every(x => cached.chats.has(x));

        if (isListUnchanged) {
            chats = cached.chats;
            timestamp = cached.timestamp;
        } else {
            for (const info of await getPastCharacterChats(context.characterId)) {
                if (info?.file_name) {
                    chats.set(getChatNameFromFile(info.file_name), info);
                }
            }
        }
    }

    // Character or group was switched while loading, don't cache possibly mismatched data
    if (getChatCacheKey() === cacheKey) {
        chatInfoCache.delete(cacheKey);
        chatInfoCache.set(cacheKey, { timestamp, chats });

        while (chatInfoCache.size > CHAT_CACHE_MAX_ENTRIES) {
            chatInfoCache.delete(chatInfoCache.keys().next().value);
        }
    }

    return Array.from(chats.values());
}

/**
 * Updates the cached info of the current chat from the chat loaded in memory.
 * Mirrors how the server reads chat info: the last message's date and text, and the number of messages.
 * The file size isn't known until the chat is fetched again (when the cache expires).
 */
function updateCachedCurrentChat() {
    const cacheKey = getChatCacheKey();
    const chatId = getCurrentChatId();
    const cached = cacheKey ? chatInfoCache.get(cacheKey) : null;
    const info = chatId ? cached?.chats.get(String(chatId)) : null;
    const { chat: messages } = SillyTavern.getContext();

    if (!cached || !info || !Array.isArray(messages)) {
        return;
    }

    const lastMessage = messages[messages.length - 1];
    cached.chats.set(String(chatId), {
        ...info,
        chat_items: messages.length,
        mes: lastMessage ? (lastMessage.mes || '[The message is empty]') : '[The chat is empty]',
        last_mes: lastMessage?.send_date || Date.now(),
    });
}

function clearChatInfoCache() {
    chatInfoCache.clear();
}

/**
 * Highlight search query in chat messages
 * @param {string} query Search query
 * @returns {void}
 */
function searchInChat(query) {
    const options = { element: 'mark', className: 'highlight' };
    const messages = jQuery(chat).find('.mes_text');
    messages.unhighlight(options);
    if (!query) {
        return;
    }
    const splitQuery = query.split(/\s|\b/);
    messages.highlight(splitQuery, options);
}

const searchDebounced = debounce((x) => searchInChat(x), 500);
const updateStatusDebounced = debounce(onOnlineStatusChange, 1000);

function addTopBar() {
    chatName.id = 'extensionTopBarChatName';
    topBar.id = 'extensionTopBar';
    searchInput.id = 'extensionTopBarSearchInput';
    searchInput.placeholder = 'Search...';
    searchInput.classList.add('text_pole');
    searchInput.type = 'search';
    searchInput.addEventListener('input', () => searchDebounced(searchInput.value.trim()));
    topBar.append(chatName, searchInput);
    sheld.insertBefore(topBar, chat);
}

function addSortOrderButton() {
    sortOrderButton.id = 'extensionTopBarSortOrder';
    sortOrderButton.classList.add('right_menu_button');
    sortOrderIcon.classList.add('fa-fw', 'fa-solid');
    sortOrderSelect.id = 'extensionTopBarSortOrderSelect';

    for (const sortOrder of sortOrders) {
        const option = document.createElement('option');
        option.value = sortOrder.value;
        option.textContent = sortOrder.label;
        sortOrderSelect.appendChild(option);
    }

    sortOrderSelect.addEventListener('change', () => setChatListSortOrder(sortOrderSelect.value));
    sortOrderButton.append(sortOrderIcon, sortOrderSelect);
    topBar.insertBefore(sortOrderButton, searchInput);
    updateSortOrderControls();
}

/**
 * Updates the sort order controls to reflect the current settings.
 */
function updateSortOrderControls() {
    const settings = getSettings();
    const chatListSortOrder = getSortOrder(settings.chatListSortOrder);

    sortOrderSelect.value = chatListSortOrder.value;
    sortOrderIcon.classList.remove(...sortOrders.map(x => x.icon));
    sortOrderIcon.classList.add(chatListSortOrder.icon);
    sortOrderButton.title = sortOrderSelect.title = t`Sort chats` + `: ${chatListSortOrder.label}`;

    const chatListSettingsSelect = /** @type {HTMLSelectElement} */ (document.getElementById('extensionTopBarSettingsChatListSort'));
    if (chatListSettingsSelect) {
        chatListSettingsSelect.value = chatListSortOrder.value;
    }

    const sideBarSettingsSelect = /** @type {HTMLSelectElement} */ (document.getElementById('extensionTopBarSettingsSideBarSort'));
    if (sideBarSettingsSelect) {
        sideBarSettingsSelect.value = getSortOrder(settings.sideBarSortOrder).value;
    }
}

/**
 * Sets the sort order of the chat name dropdown.
 * @param {string} value Sort order value
 */
function setChatListSortOrder(value) {
    const settings = getSettings();
    settings.chatListSortOrder = getSortOrder(value).value;
    saveSettingsDebounced();
    updateSortOrderControls();
    setChatName(getCurrentChatId());
}

/**
 * Sets the sort order of the chats sidebar.
 * @param {string} value Sort order value
 */
async function setSideBarSortOrder(value) {
    const settings = getSettings();
    settings.sideBarSortOrder = getSortOrder(value).value;
    saveSettingsDebounced();
    updateSortOrderControls();
    await populateSideBar();
}

function addSettings() {
    const settingsContainer = document.getElementById('extensions_settings2') ?? document.getElementById('extensions_settings');

    if (!settingsContainer) {
        console.warn('Extension settings container not found. Settings will not be added.');
        return;
    }

    const drawer = document.createElement('div');
    drawer.id = 'extensionTopBarSettings';
    drawer.classList.add('inline-drawer');

    const header = document.createElement('div');
    header.classList.add('inline-drawer-toggle', 'inline-drawer-header');
    const title = document.createElement('b');
    title.textContent = t`Chat Top Bar`;
    const chevron = document.createElement('div');
    chevron.classList.add('inline-drawer-icon', 'fa-solid', 'fa-circle-chevron-down', 'down');
    header.append(title, chevron);

    const content = document.createElement('div');
    content.classList.add('inline-drawer-content');

    /**
     * @param {string} id Select element ID
     * @param {string} labelText Label text
     * @param {(value: string) => any} onChange Change handler
     */
    const createSortSelect = (id, labelText, onChange) => {
        const label = document.createElement('label');
        label.htmlFor = id;
        label.textContent = labelText;

        const select = document.createElement('select');
        select.id = id;
        select.classList.add('text_pole');

        for (const sortOrder of sortOrders) {
            const option = document.createElement('option');
            option.value = sortOrder.value;
            option.textContent = sortOrder.label;
            select.appendChild(option);
        }

        select.addEventListener('change', () => onChange(select.value));
        content.append(label, select);
    };

    createSortSelect('extensionTopBarSettingsChatListSort', t`Chat list sort order`, setChatListSortOrder);
    createSortSelect('extensionTopBarSettingsSideBarSort', t`Sidebar sort order`, setSideBarSortOrder);

    const hint = document.createElement('small');
    hint.classList.add('extensionTopBarSettingsHint');
    hint.textContent = t`Creation date is read from the chat file name. Chats without a date in their name are listed last. Sorting by activity needs to read every chat file the first time, which may be slower for characters with many chats.`;
    content.append(hint);

    drawer.append(header, content);
    settingsContainer.appendChild(drawer);
    updateSortOrderControls();
}

function addIcons() {
    icons.forEach(icon => {
        const iconElement = document.createElement('i');
        iconElement.id = icon.id;
        iconElement.className = icon.icon;
        iconElement.title = icon.title;
        iconElement.tabIndex = 0;
        iconElement.classList.add('right_menu_button');
        iconElement.addEventListener('click', () => {
            if (iconElement.classList.contains('not-in-chat')) {
                return;
            }
            icon.onClick();
        });
        if (icon.position === 'left') {
            topBar.insertBefore(iconElement, chatName);
            return;
        }
        if (icon.position === 'right') {
            topBar.appendChild(iconElement);
            return;
        }
        if (icon.position === 'middle') {
            topBar.insertBefore(iconElement, searchInput);
            return;
        }
        if (icon.id === 'extensionTopBarRenameChat' && typeof renameChat !== 'function') {
            iconElement.classList.add('displayNone');
        }
    });
}

function addSideBar() {
    if (!draggableTemplate) {
        console.warn(t`Draggable template not found. Side bar will not be added.`);
        return;
    }

    const fragment = /** @type {DocumentFragment} */ (draggableTemplate.content.cloneNode(true));
    const draggable = fragment.querySelector('.draggable');
    const closeButton = fragment.querySelector('.dragClose');

    if (!draggable || !closeButton) {
        console.warn(t`Failed to find draggable or close button. Side bar will not be added.`);
        return;
    }

    draggable.id = 'extensionSideBar';
    closeButton.addEventListener('click', onToggleSidebarClick);

    const scrollContainer = document.createElement('div');
    scrollContainer.id = 'extensionSideBarContainer';
    draggable.appendChild(scrollContainer);

    const loaderContainer = document.createElement('div');
    loaderContainer.id = 'extensionSideBarLoader';
    draggable.appendChild(loaderContainer);

    const loaderIcon = document.createElement('i');
    loaderIcon.className = 'fa-2x fa-solid fa-gear fa-spin';
    loaderContainer.appendChild(loaderIcon);

    movingDivs.appendChild(draggable);
}

function addConnectionProfiles() {
    connectionProfiles.id = 'extensionConnectionProfiles';
    connectionProfilesStatus.id = 'extensionConnectionProfilesStatus';
    connectionProfilesSelect.id = 'extensionConnectionProfilesSelect';
    connectionProfilesSelect.title = t`Switch connection profile`;

    const connectionProfilesServerIcon = document.createElement('i');
    connectionProfilesServerIcon.id = 'extensionConnectionProfilesIcon';
    connectionProfilesServerIcon.className = 'fa-fw fa-solid fa-network-wired';

    connectionProfiles.append(connectionProfilesServerIcon, connectionProfilesSelect, connectionProfilesStatus, connectionProfilesIcon);
    sheld.insertBefore(connectionProfiles, chat);

    apiBlock.querySelectorAll('select').forEach(select => {
        select.addEventListener('input', () => updateStatusDebounced());
    });
}

function bindConnectionProfilesSelect() {
    waitUntilCondition(() => document.getElementById('connection_profiles') !== null).then(() => {
        const connectionProfilesMainSelect = /** @type {HTMLSelectElement} */ (document.getElementById('connection_profiles'));
        if (!connectionProfilesMainSelect) {
            return;
        }
        connectionProfilesSelect.addEventListener('change', async () => {
            connectionProfilesMainSelect.value = connectionProfilesSelect.value;
            connectionProfilesMainSelect.dispatchEvent(new Event('change'));
        });
        connectionProfilesMainSelect.addEventListener('change', async () => {
            connectionProfilesSelect.value = connectionProfilesMainSelect.value;
        });
        const observer = new MutationObserver(() => {
            connectionProfilesSelect.innerHTML = connectionProfilesMainSelect.innerHTML;
            connectionProfilesSelect.value = connectionProfilesMainSelect.value;
        });
        observer.observe(connectionProfilesMainSelect, { childList: true });
    });
}

async function onToggleSidebarClick() {
    const sidebar = document.getElementById('extensionSideBar');
    const toggle = document.getElementById('extensionTopBarToggleSidebar');

    if (!sidebar || !toggle) {
        console.warn(t`Sidebar or toggle button not found`);
        return;
    }

    toggle.classList.toggle('active');
    const alreadyVisible = sidebar.classList.contains('visible');

    const keyframes = [
        { opacity: alreadyVisible ? 1 : 0 },
        { opacity: alreadyVisible ? 0 : 1 },
    ];
    const options = {
        duration: animation_duration,
        easing: animation_easing,
    };

    const animation = sidebar.animate(keyframes, options);

    if (alreadyVisible) {
        await animation.finished;
        sidebar.classList.toggle('visible');
        await populateSideBar();
    } else {
        sidebar.classList.toggle('visible');
        await populateSideBar();
        await animation.finished;
    }

    savePanelsState();
}

/**
 * Populates the sidebar with the list of chats.
 * @param {object[]|null} [prefetchedChats] Already fetched and prettified chat files, if available
 */
async function populateSideBar(prefetchedChats = null) {
    const sidebar = document.getElementById('extensionSideBar');
    const loader = document.getElementById('extensionSideBarLoader');
    const container = document.getElementById('extensionSideBarContainer');

    if (!loader || !container || !sidebar) {
        return;
    }

    if (!sidebar.classList.contains('visible')) {
        container.innerHTML = '';
        return;
    }

    loader.classList.add('displayNone');
    const processId = uuidv4();
    const scrollTop = container.scrollTop;
    container.dataset.processId = processId;
    const chatId = getCurrentChatId();
    const chatFiles = Array.isArray(prefetchedChats) ? [...prefetchedChats] : (await getChatFiles()).map(prettifyChat);
    const chats = sortChats(chatFiles, getSortOrder(getSettings().sideBarSortOrder).value);

    if (container.dataset.processId !== processId) {
        console.log(t`Aborting populateSideBar due to process id mismatch`);
        return;
    }

    container.innerHTML = '';

    for (const chat of chats) {
        const sideBarItem = document.createElement('div');
        sideBarItem.classList.add('sideBarItem');

        sideBarItem.addEventListener('click', async () => {
            if (chat.file_name === chatId || sideBarItem.classList.contains('selected')) {
                return;
            }

            container.childNodes.forEach(x => x instanceof HTMLElement && x.classList.remove('selected'));
            sideBarItem.classList.add('selected');
            await openChatById(chat.file_name);
        });

        const isSelected = chat.file_name === chatId;
        sideBarItem.classList.toggle('selected', isSelected);

        const chatName = document.createElement('div');
        chatName.classList.add('chatName');
        chatName.textContent = chat.file_name;
        chatName.title = chat.file_name;

        const chatDate = document.createElement('small');
        chatDate.classList.add('chatDate');
        chatDate.textContent = chat.last_mes.isValid() ? chat.last_mes.format('l') : '';
        chatDate.title = chat.last_mes.isValid() ? chat.last_mes.format('LL LT') : '';

        const chatNameContainer = document.createElement('div');
        chatNameContainer.classList.add('chatNameContainer');
        chatNameContainer.append(chatName, chatDate);

        const chatMessage = document.createElement('div');
        chatMessage.classList.add('chatMessage');
        chatMessage.textContent = chat.mes;
        chatMessage.title = chat.mes;

        const chatStats = document.createElement('div');
        chatStats.classList.add('chatStats');

        const counterBlock = document.createElement('div');
        counterBlock.classList.add('counterBlock');

        const counterIcon = document.createElement('i');
        counterIcon.classList.add('fa-solid', 'fa-comment', 'fa-xs');

        const counterText = document.createElement('small');
        counterText.textContent = chat.chat_items;

        counterBlock.append(counterIcon, counterText);

        const fileSizeText = document.createElement('small');
        fileSizeText.classList.add('fileSize');
        fileSizeText.textContent = chat.file_size;

        chatStats.append(counterBlock, fileSizeText);

        const chatMessageContainer = document.createElement('div');
        chatMessageContainer.classList.add('chatMessageContainer');
        chatMessageContainer.append(chatMessage, chatStats);

        sideBarItem.append(chatNameContainer, chatMessageContainer);
        container.appendChild(sideBarItem);
    }

    container.scrollTop = scrollTop;

    /** @type {HTMLElement} */
    const selectedElement = container.querySelector('.selected');
    const isSelectedElementVisible = selectedElement && selectedElement.offsetTop >= container.scrollTop && selectedElement.offsetTop <= container.scrollTop + container.clientHeight;
    if (selectedElement && !isSelectedElementVisible) {
        container.scrollTop = selectedElement.offsetTop - container.clientHeight / 2;
    }

    loader.classList.add('displayNone');
}

async function openChatById(chatId) {
    const context = SillyTavern.getContext();

    if (!chatId) {
        return;
    }

    if (typeof openGroupChat === 'function' && context.groupId) {
        await openGroupChat(context.groupId, chatId);
        return;
    }

    if (typeof openCharacterChat === 'function' && context.characterId !== undefined) {
        await openCharacterChat(chatId);
        return;
    }
}

async function onChatNameChange() {
    const chatId = chatName.value;
    await openChatById(chatId);
}

async function onToggleConnectionProfilesClick() {
    const button = document.getElementById('extensionTopBarToggleConnectionProfiles');

    if (!button) {
        console.warn('Connection profiles button not found');
        return;
    }

    button.classList.toggle('active');
    connectionProfiles.classList.toggle('visible');
    savePanelsState();
    await onOnlineStatusChange();
}

async function onOnlineStatusChange() {
    if (!connectionProfiles.classList.contains('visible')) {
        return;
    }

    const connectionProfilesMainSelect = /** @type {HTMLSelectElement} */ (document.getElementById('connection_profiles'));
    if (connectionProfilesMainSelect) {
        connectionProfilesSelect.innerHTML = connectionProfilesMainSelect.innerHTML;
        connectionProfilesSelect.value = connectionProfilesMainSelect.value;
    } else {
        connectionProfilesSelect.classList.add('displayNone');
    }

    if (connectionProfilesStatus.nextElementSibling?.classList?.contains('icon-svg')) {
        connectionProfilesStatus.nextElementSibling.remove();
    }

    const { SlashCommandParser, onlineStatus, mainApi } = SillyTavern.getContext();

    if (onlineStatus === 'no_connection') {
        connectionProfilesStatus.classList.add('offline');
        connectionProfilesStatus.textContent = t`No connection...`;

        const nullIcon = new Image();
        nullIcon.classList.add('icon-svg', 'null-icon');
        connectionProfilesStatus.insertAdjacentElement('afterend', nullIcon);
        return;
    }

    async function getCurrentAPI() {
        let currentAPI = mainApi;
        try {
            const commandResult = await SlashCommandParser.commands['api'].callback({ quiet: 'true' }, '');
            if (commandResult) {
                currentAPI = commandResult;
            }
        } catch (error) {
            console.error(t`Failed to get current API`, error);
        }
        const fancyNameOption = apiBlock.querySelector(`select:not(#main_api) option[value="${currentAPI}"]`) ?? apiBlock.querySelector(`select#main_api option[value="${currentAPI}"]`);
        if (fancyNameOption) {
            // Remove text in parentheses or brackets
            return fancyNameOption.textContent.replace(/[[(].*[\])]/, '').trim();
        }
        return currentAPI;
    }

    async function getCurrentModel() {
        let currentModel = onlineStatus;
        try {
            const commandResult = await SlashCommandParser.commands['model'].callback({ quiet: 'true' }, '');
            if (commandResult && typeof commandResult === 'string') {
                currentModel = commandResult;
            }
        } catch (error) {
            console.error(t`Failed to get current model`, error);
        }
        const fancyNameOption = apiBlock.querySelector(`option[value="${currentModel}"]`);
        if (fancyNameOption) {
            return fancyNameOption.textContent.trim();
        }
        return currentModel;
    }

    const [currentAPI, currentModel] = await Promise.all([getCurrentAPI(), getCurrentModel()]);
    await addConnectionProfileIcon();
    connectionProfilesStatus.classList.remove('offline');
    connectionProfilesStatus.textContent = `${currentAPI} – ${currentModel}`;
}

async function addConnectionProfileIcon() {
    return new Promise((resolve) => {
        const modelName = getGeneratingApi();
        const image = new Image();
        image.classList.add('icon-svg');
        image.src = `/img/${modelName}.svg`;

        image.onload = async function () {
            connectionProfilesStatus.insertAdjacentElement('afterend', image);
            await SVGInject(image);
            resolve();
        };

        image.onerror = function () {
            resolve();
        };

        // Prevent infinite waiting
        setTimeout(() => resolve(), 500);
    });
}

function savePanelsState() {
    localStorage.setItem('topBarPanelsState', JSON.stringify({
        sidebarVisible: document.getElementById('extensionSideBar')?.classList.contains('visible'),
        connectionProfilesVisible: document.getElementById('extensionConnectionProfiles')?.classList.contains('visible'),
    }));
}

function restorePanelsState() {
    const state = JSON.parse(localStorage.getItem('topBarPanelsState'));

    if (!state) {
        return;
    }

    if (state.sidebarVisible) {
        document.getElementById('extensionTopBarToggleSidebar')?.click();
    }

    if (state.connectionProfilesVisible) {
        document.getElementById('extensionTopBarToggleConnectionProfiles')?.click();
    }
}

// Init extension on load
(async function () {
    addJQueryHighlight();
    patchSheldIfNeeded();
    addTopBar();
    addIcons();
    addSortOrderButton();
    addSideBar();
    addSettings();
    addConnectionProfiles();
    setChatName(getCurrentChatId());
    chatName.addEventListener('change', onChatNameChange);
    const setChatNameDebounced = debounce(() => setChatName(getCurrentChatId()), debounce_timeout.short);
    for (const eventName of [event_types.CHAT_CHANGED, event_types.CHAT_DELETED, event_types.GROUP_CHAT_DELETED]) {
        eventSource.on(eventName, setChatNameDebounced);
    }
    eventSource.once(event_types.APP_READY, () => {
        bindConnectionProfilesSelect();
        restorePanelsState();
    });
    eventSource.on(event_types.ONLINE_STATUS_CHANGED, updateStatusDebounced);
    const messageEvents = [
        event_types.MESSAGE_SENT,
        event_types.MESSAGE_RECEIVED,
        event_types.MESSAGE_EDITED,
        event_types.MESSAGE_UPDATED,
        event_types.MESSAGE_DELETED,
        event_types.MESSAGE_SWIPED,
        event_types.MESSAGE_SWIPE_DELETED,
    ];
    for (const eventName of messageEvents.filter(Boolean)) {
        eventSource.on(eventName, updateCachedCurrentChat);
    }
    // These may change chats of other characters (or the cache keys), so start over
    const invalidatingEvents = [
        event_types.CHARACTER_RENAMED,
        event_types.CHARACTER_RENAMED_IN_PAST_CHAT,
        event_types.CHARACTER_DELETED,
    ];
    for (const eventName of invalidatingEvents.filter(Boolean)) {
        eventSource.on(eventName, clearChatInfoCache);
    }
})();
