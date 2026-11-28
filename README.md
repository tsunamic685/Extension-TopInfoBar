# Chat Top Info Bar

Adds a top bar to the chat window with shortcuts to quick actions (left to right):

- Open a sidebar with a chats list
- Open chat file manager
- View chat file name and switch chats
- Change the sort order of the chats list
- Search in the chat
- Create new chat
- Rename current chat file
- Delete current chat
- Close current chat

## Sorting chats

Click the sort button next to the chat name to choose how the chats dropdown is ordered:

- Name (A-Z) - default
- Name (Z-A)
- Newest to oldest
- Oldest to newest
- Latest activity
- Oldest activity

The current chat is always pinned at the top of the dropdown, with the rest of the chats below it in the chosen order, so the list opens at the top instead of scrolling to the current chat.

The sort order of the chats dropdown and the sidebar can also be set separately in the Extensions panel under "Chat Top Bar". The sidebar is sorted by latest activity by default.

SillyTavern doesn't store a chat's creation date, so "newest/oldest" uses the timestamp in the chat file name (e.g. `Seraphina - 2025-08-08@12h34m56s`). Chats without a timestamp in their name, such as renamed chats, are listed last in name order. Sorting by activity needs to read every chat file, which can be slow for characters with many chats. The results are cached, so this normally happens only once per character or group: the cache is checked against the list of chat files on each use (new, renamed and deleted chats are picked up), the open chat is updated as you send, edit, swipe and delete messages, and everything is refreshed after 5 minutes to catch changes made in other tabs or devices.

## How to install

Use this URL with the extension installer: `https://github.com/SillyTavern/Extension-TopInfoBar`

## License

AGPLv3
