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

The sort order of the chats dropdown and the sidebar can also be set separately in the Extensions panel under "Chat Top Bar". The sidebar is sorted by latest activity by default.

SillyTavern doesn't store a chat's creation date, so "newest/oldest" uses the timestamp in the chat file name (e.g. `Seraphina - 2025-08-08@12h34m56s`). Chats without a timestamp in their name, such as renamed chats, are listed last in name order. Sorting by activity reads every chat file, which can be slower for characters with many chats.

## How to install

Use this URL with the extension installer: `https://github.com/SillyTavern/Extension-TopInfoBar`

## License

AGPLv3
