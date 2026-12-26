# g-writer

[한국어](README.md) | **English**

A Windows and Mac app for writing and publishing to your Ghost blog. Write as you would in a word processor and publish with one button, without opening Ghost Admin in a browser.

![Writing a post](docs/images/main-en.png)

## Features

- **What you see is what you get:** Uses the same editor as Ghost, so posts written on the web open unchanged. If a post has cards the app doesn't know, it tells you instead of opening it and losing content.
- **Ribbon:** Modeled on [Open Live Writer](https://github.com/OpenLiveWriter/OpenLiveWriter). Text styles, headings, lists, pictures, galleries, bookmarks, callouts and more.
- **Pictures:** Paste a screenshot or drop a file. They're uploaded when you send the post.
- **Autosave:** Works offline. Posts are saved in `Documents/g-writer` on your computer.
- **Drafts and publishing:** Set tags, feature image, visibility, URL and excerpt. You can also edit published posts.
- **Conflict warnings:** If a post was changed on the web, the app asks what to do instead of overwriting it.
- **AI (optional):** Chat with Claude in the side panel to polish your post and get drafts, translations, titles and tags. Uses your own API key.
- **Appearance:** Light and dark, Korean and English.

## Requirements

- Windows 10/11 (x64) or macOS (Apple Silicon, Intel)
- A Ghost blog and an administrator account. Tested with Ghost 6.85.

## Install

Download from [Gitea releases](https://gitea.nurilab.pe.kr/nuricom/g-writer/releases/latest) or [GitHub releases](https://github.com/zardkim/g-writer/releases/latest). The files are identical.

| Computer | File |
|---|---|
| Windows | `x64.exe` (or `x64.zip` to run without installing) |
| Mac, Apple Silicon | `mac-arm64.dmg` |
| Mac, Intel | `mac-x64.dmg` |

The app isn't signed with a paid certificate, so you'll see a warning the first time.

- **Windows:** Choose **More info**, then **Run anyway**.
- **Mac:** Move the app to Applications. Before you open it for the first time, run this in **Terminal**:

  ```bash
  xattr -cr "/Applications/g-writer.app"
  ```

  It removes the quarantine mark macOS puts on downloaded apps. Without it, the app won't open.

### Updates

When a new version is out, an **Update** button appears at the top right. Choose it to download and install the new version and restart the app. Your post is saved first. In **File → Options** you can check for updates yourself or turn off automatic checks.

- Versions up to 0.2.2 don't have this, so install the new version yourself once.
- If the app can't replace itself, for example when you use `x64.zip` or keep the Mac app where it can't be changed, the button opens the download page.

## Connect your blog

A setup wizard opens the first time you start the app. Have your blog address and an Admin API key ready.

1. In Ghost Admin, open **Settings → Integrations**.
2. Choose **Add custom integration** and name it `g-writer`.
3. Copy the **Admin API key**.
4. Enter the blog address and the key in the wizard and choose **Connect**. A message tells you the result.

You can write without connecting. To connect later or change the connection, use **Blog account → Connect blog**.

## Connecting the AI

The AI is optional. You need a [Claude API key](https://platform.claude.com/keys/api-keys), and you pay Anthropic directly for what you use.

1. Click **AI** on the **Home** tab and open **AI settings**.
2. Read what is sent, agree, enter your key and click **Connect**. When you create the key, set its Scope to a single workspace.
3. Select some text and click **Polish**, or ask your own question. Answers go into your post only when you click **Replace selection** or **Insert below**.

The default model is Claude Sonnet 5.6; change it in AI settings. Costs shown are estimates, so check the Claude Console for actual charges.

## Privacy

- The API key gives access to member data as well as posts. The app encrypts it with your operating system's secure storage and keeps it only on this computer.
- The app talks to the blog you connect and collects no usage data. It also asks GitHub whether there's a new version, which you can turn off in Options. Embeds in a post, such as videos, may load content from their own sites.
- If you connect the AI, your questions, the chat, your tone setting, and the title and text you choose (including link addresses and picture descriptions) are sent to Anthropic. Suggested details also send the whole post and your blog's tag names. Your blog's API key, member data, pictures and files, and other posts are never sent. If a safety check declines a question, Anthropic may retry it with another Claude model. Chat history is kept only in the post folder on this computer.

## Known limits

- Text inside the editor's cards comes from Ghost and is always in English.
- Tables go in a Markdown card.
- Scheduling and preview aren't available yet.

## Development

See the [wiki](https://gitea.nurilab.pe.kr/nuricom/g-writer/wiki) (in Korean) for setup, architecture and releases. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). The [Koenig](https://github.com/TryGhost/Koenig) editor and [Electron](https://github.com/electron/electron) are also MIT licensed. Licenses of all bundled software are in **File → About**.

g-writer is a personal project, not affiliated with the Ghost Foundation, Microsoft or the Open Live Writer project.
