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
- **Mac:** Move the app to Applications and open it once. Then open **System Settings → Privacy & Security** and choose **Open Anyway**.

## Connect your blog

1. In Ghost Admin, open **Settings → Integrations**.
2. Choose **Add custom integration** and name it `g-writer`.
3. Copy the **Admin API key**.
4. In the app, open **Blog account → Connect blog** and enter the blog address and the key.

You can write without connecting.

## Privacy

- The API key gives access to member data as well as posts. The app encrypts it with your operating system's secure storage and keeps it only on this computer.
- The app talks to the blog you connect and collects no usage data. Embeds in a post, such as videos, may load content from their own sites.

## Known limits

- Text inside the editor's cards comes from Ghost and is always in English.
- Tables go in a Markdown card.
- Scheduling and preview aren't available yet.

## Development

See the [wiki](https://gitea.nurilab.pe.kr/nuricom/g-writer/wiki) (in Korean) for setup, architecture and releases. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). The [Koenig](https://github.com/TryGhost/Koenig) editor and [Electron](https://github.com/electron/electron) are also MIT licensed. Licenses of all bundled software are in **File → About**.

g-writer is a personal project, not affiliated with the Ghost Foundation, Microsoft or the Open Live Writer project.
