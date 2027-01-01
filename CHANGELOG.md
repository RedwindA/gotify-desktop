# Changelog

The section of each version is used for the update window and GitHub Release notes.

## 0.3.15

- Updates are now signed with a new key. Please install this version: 0.3.14 and earlier cannot install later versions automatically, and would need a manual download from GitHub.

## 0.3.14

- Gotify Desktop is now available as a single AppImage for Linux (x86_64). Make it executable and open it directly. Use AppImageUpdate or Gear Lever to keep it up to date.

## 0.3.13

- In a wide window, drag the divider between the message list and the reading pane to resize the list. The app remembers the width and leaves room for the reading pane's actions.
- Message previews now show escaped Markdown characters as they appear in the reading pane. For example, `backup\_daily` displays as `backup_daily`. Plain-text previews keep underscores and other punctuation.
- Right-clicking a message in the list opens its menu next to the pointer.

## 0.3.12

- Markdown messages show images embedded in the message itself, such as `![](data:image/jpeg;base64,...)`, as Gotify's web UI does, and Copy as image includes them. PNG, JPEG, GIF, WebP, AVIF and BMP show; SVG stays hidden.
- Dialogs no longer blur the window behind them, and their close button is smaller.
- Delete actions in menus and error outlines are a lighter red.

## 0.3.11

- The sidebar is calmer: a row's menu button shows under the pointer or on keyboard focus, in the place of its unread count.
- A high-priority message shows its whole title in the list: the priority label moved to the line below.
- The group titles in Settings line up with their settings.
- A server whose saved sign-in can't be read no longer stays stuck: the app tries again, or asks you to sign in again when the file is damaged.
- The tray no longer shows a server as offline for a moment at launch.
- During a long burst of messages, the summary notification is updated in place, quietly, instead of notifying again.

## 0.3.10

- On macOS, when notifications are turned off for Gotify Desktop or still wait for your answer, the message list and Settings say so, with a button that opens the app's notification settings; Settings also tells when banners are off. macOS asks only once: quitting the app before answering leaves notifications off.

## 0.3.9

- With the window open, the message list no longer keeps the CPU busy: its loading spinner shows only while the next messages load.
- Message history in Settings shows how many messages are stored and how much space they take.

## 0.3.8

- Copy as image no longer flashes the window: the app draws the picture of the message by itself.

## 0.3.7

- Copy as image now shows only the message itself, without the app's icon, the title or the time.

## 0.3.6

- Copying a message as an image a second time no longer leaves the window covered by the message.

## 0.3.5

- Copy as image, in a message's menu and at the top of the reading pane, puts the message on the clipboard as a picture, for chat apps that don't show markdown or tables.

## 0.3.4

- In a wide window, the message list and the reading pane each have their own title-bar row: the list shows the title, unread count and Mark all as read above the search, and the reading pane's actions sit at the top. The message is centered in the reading pane, and Settings is centered too.
- Right-clicking the search field, the server dialog's fields or the do not disturb times shows the app's own menu with Cut, Copy, Paste and Select all, in the app's language.

## 0.3.3

- On Windows, messages containing emoji show notifications again.

## 0.3.2

- With the language set to follow the system, the app shows Chinese on Chinese systems again. Since 0.2.4 it showed English.
- The update window and the macOS menus show the language chosen in Settings too.

## 0.3.1

- Drag apps in the sidebar to reorder them, or use Move up and Move down in their menu. The order is the server's, so the web UI and other clients show it too (Gotify 2.9 or later).

## 0.3.0

- Messages deleted on the server, in the web UI or another client, disappear here too: on every connect and every 10 minutes.
- Settings has Message history: keep messages forever, or for 1 week up to 1 year. Older ones are deleted from this computer only.
- On Windows, the app uses the system proxy from Internet Options and its bypass list; HTTPS_PROXY, HTTP_PROXY and NO_PROXY take priority.
- Ctrl-click, Shift-click, Shift+arrow keys or Ctrl+A select several messages to mark as read or delete together. Each app and server in the sidebar has Delete all messages.
- Notifications have Mark as read and Open link buttons, and summaries Mark all as read. Marking messages read also clears their notifications.

## 0.2.4

- Inline code in markdown messages copies with a click.
- Bare web and e-mail addresses in messages are links that open in the default app, and links are underlined.
- On Windows, a maximized window stays on its display after being restored from minimized.

## 0.2.3

- Clicking a notification selects its message in the reading pane every time, also from All messages.
- On macOS, Send test notification reports why the system refused a notification instead of saying it was sent.

## 0.2.2

- On macOS, resizing the window or entering full screen no longer crashes.
- On Windows, a call from the page ends when the window closes or the webview cannot start.

## 0.2.1

- On macOS, right-clicking a message shows its menu again, and selected text stays selected while the menu is open.
- The Copy text button in the reading pane shows a check after copying.

## 0.2.0

- Messages show in a mail-style layout: a list and a reading pane, or one pane in a narrow window. Arrow keys, Delete, Ctrl+F and Escape work in the list.
- The window looks like a desktop app: Mica on Windows 11 and the sidebar material on macOS, the system accent color and font, and one 48px title bar row.
- Browser behaviour is gone: no page zoom, reload, print or find, no text selection outside messages, and dropped files no longer open in the window.
- Removing a server asks in a native dialog. Ctrl+, opens Settings and Ctrl+N adds a server; macOS gets a menu bar with both.
- Settings has Check for updates and a link to the source code on GitHub.

## 0.1.6

- Opening a notification for the newest message stays on the latest messages, so "Viewing older messages" only appears when newer ones exist.
- Notification bodies are no longer cut off at 300 characters.

## 0.1.5

- Hide the default browser context menu outside text fields in production builds, while keeping native editing commands and message actions.
- Add Copy selected text to message menus without losing the selection when the menu opens.
- Dismiss success toasts, such as Test notification sent, after two seconds.

## 0.1.2

- On Windows, reading a message removes its toast from the notification center.
- After a reconnect, missed messages are saved together and one notification shows the full count.
- Opening a notification can land on older messages, with a banner to return to the latest.
- Marking messages read reports a failure and tries those messages again.
- Pending notifications are no longer replayed after a restart.

## 0.1.1

- Fix text selection in message titles, plain-text bodies and Markdown bodies while keeping the message context menu available.

## 0.1.0

- First release: receive messages from one or more Gotify servers in the tray, with native notifications, local history and automatic updates.
