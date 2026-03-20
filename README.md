# Inbox Pulse

A minimal Chrome extension that connects up to 5 Gmail accounts, shows a combined unread count as a badge, and lets you read emails right from the popup.

## Features

- **Multi-account** - Connect up to 5 Gmail accounts
- **Badge count** - Combined unread count on the extension icon, auto-refreshes every 2 minutes
- **Email preview** - Click an email to read it in a modal without leaving the popup
- **Mark as read** - Emails are marked as read when opened; "Mark all as read" button for bulk action
- **Open in Gmail** - Arrow button in the email modal opens the thread in Gmail
- **Dynamic tabs** - Account tabs appear/disappear as you connect/disconnect accounts
- **Zero dependencies** - Plain HTML/CSS/JS, Manifest V3, no build tools

## Setup

### 1. Create a Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project (or select an existing one)
3. Go to **APIs & Services** > **Library**
4. Search for **Gmail API** and enable it

### 2. Configure OAuth Consent Screen

1. Go to **APIs & Services** > **OAuth consent screen**
2. Choose **External** user type
3. Fill in the required fields (app name, support email)
4. Add the scope: `https://www.googleapis.com/auth/gmail.modify`
5. Under **Test users**, add every Google account you want to connect (required while the app is in "Testing" status)
6. Save

### 3. Create OAuth Credentials

1. Go to **APIs & Services** > **Credentials**
2. Click **Create Credentials** > **OAuth client ID**
3. Application type: **Web application**
4. Name: anything (e.g. "Inbox Pulse")
5. Leave **Authorized JavaScript origins** empty
6. Under **Authorized redirect URIs**, add:
   ```
   https://<your-extension-id>.chromiumapp.org/
   ```
   (You'll get the extension ID in the next step - come back and add this after)
7. Click **Create** and copy the **Client ID**

### 4. Load the Extension

1. Clone this repo:
   ```bash
   git clone https://github.com/pyyupsk/inbox-pulse.git
   ```
2. Open `manifest.json` and replace the `client_id` value with your Client ID:
   ```json
   "oauth2": {
     "client_id": "YOUR_CLIENT_ID.apps.googleusercontent.com",
     ...
   }
   ```
3. Open `chrome://extensions` in Chrome
4. Enable **Developer mode** (top right toggle)
5. Click **Load unpacked** and select the `inbox-pulse` folder
6. Note the **extension ID** shown under "Inbox Pulse" (a long string like `abcdefghijklmnop...`)
7. Go back to Google Cloud Console > Credentials > your OAuth client
8. Add the redirect URI: `https://<extension-id>.chromiumapp.org/` (with trailing slash)
9. Wait a few minutes for the changes to propagate

### 5. Connect Your Accounts

1. Click the Inbox Pulse icon in the Chrome toolbar
2. Click **Connect Gmail Account**
3. Sign in with your Google account and authorize
4. Click the **+** tab to add more accounts (up to 5)

> **Note:** Every Google account you connect must be added as a **test user** in the OAuth consent screen while the app is in testing mode.

## File Structure

```
inbox-pulse/
  manifest.json       - MV3 config, permissions, OAuth client ID
  background.js       - Service worker: auth, polling, badge updates
  gmail.js            - Gmail API client (shared ES module)
  popup.html          - Popup markup
  popup.js            - Popup logic: tabs, email list, modal
  popup.css           - Styles
  icons/              - Extension icons (16/32/48/128px PNGs)
  generate-icons.html - Helper to regenerate icons via canvas
```

## How It Works

- **Auth**: Uses `chrome.identity.launchWebAuthFlow` with Google's OAuth2 implicit grant flow. Each account gets its own access token stored in `chrome.storage.local`.
- **Polling**: A `chrome.alarms` alarm fires every 2 minutes, fetching unread counts via the Gmail API for all connected accounts, then updating the badge.
- **Email reading**: Clicking an email fetches the full message (HTML or plain text) and displays it in a sandboxed iframe within the popup. The message is simultaneously marked as read.
- **Token refresh**: When a token nears expiry, the extension attempts a silent re-auth. If that fails, the account shows a "Session expired" state with a reconnect button.

## Permissions

| Permission | Why |
|------------|-----|
| `identity` | OAuth2 authentication via `launchWebAuthFlow` |
| `storage` | Persist account tokens and state |
| `alarms` | Periodic polling for unread counts |
| `gmail.googleapis.com` | Gmail API for reading emails and marking as read |

## License

MIT
