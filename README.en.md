# g-writer

[한국어](README.md)

A Windows and Mac app for writing and publishing to your Ghost blog. The layout is modeled on [Open Live Writer](https://github.com/OpenLiveWriter/OpenLiveWriter) but written from scratch. Not affiliated with Microsoft or the Ghost Foundation.

## How to use

1. In Ghost Admin, open Settings → Integrations, create a custom integration and copy its Admin API key.
2. In the app, open the **Blog account** tab, choose **Connect blog** and enter the blog address and the key. You can write without connecting.
3. Write your post, then choose **Send draft** or **Publish**.

Posts are saved automatically in `Documents/g-writer`, one folder per post. Pictures and files are uploaded when you send the post.

The app is available in Korean and English. Change the language in **File → Options**. Text inside the editor's cards comes from Ghost and is always in English.

The API key also gives access to member data. The app encrypts it with your computer's secure storage.

The installers aren't signed with a paid certificate, so you'll see a warning the first time. On Windows choose **More info → Run anyway**. On Mac open **System Settings → Privacy & Security → Open Anyway**.

## Development

Requires Node.js 24 or later.

```bash
npm ci
npx install-electron
npm start
```

License: MIT
