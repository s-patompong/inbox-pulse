# Inbox Pulse

Chrome extension (Manifest V3) that aggregates unread Gmail across up to 5 accounts.

## Architecture

- **No build tools** - plain HTML/CSS/JS, loaded as unpacked extension
- **ES modules** - `background.js` and `popup.js` both import from `gmail.js`
- **Service worker** (`background.js`) handles auth, polling, badge, and message passing
- **Popup** (`popup.html/js/css`) renders UI and communicates with background via `chrome.runtime.sendMessage`

## Key files

- `gmail.js` - All Gmail API calls (fetch, read, mark as read)
- `background.js` - Auth flow, token refresh, 2-min polling alarm, badge updates
- `popup.js` - Dynamic tab rendering, email list, modal viewer
- `popup.css` - All styles, including modal expand behavior

## Conventions

- `chrome.storage.local` stores accounts as a flat array of `{ email, accessToken, expiresAt, unreadCount }` objects
- Max 5 accounts, enforced in both `background.js` and `popup.js`
- Gmail accent color: `#DB4437`
- No external dependencies
