# g-writer

[한국어](README.md) | **English**

A Windows and Mac app for writing and publishing to your Ghost blog. Write as you would in a word processor and publish with one button, without opening Ghost Admin in a browser.

![Writing a post](docs/images/main-en.png)

## Features

- **What you see is what you get:** Uses the same editor as Ghost, so posts written on the web open unchanged. If a post has cards the app doesn't know, it tells you instead of opening it and losing content.
- **Ribbon:** Modeled on [Open Live Writer](https://github.com/OpenLiveWriter/OpenLiveWriter). Text styles, headings, lists, pictures, galleries, bookmarks, callouts and more.
- **Insert right where you are:** Click a paragraph and use the **+** button to add pictures and cards there.
- **Font and text size:** Choose a web font and size for each post, including Korean fonts such as Nanum Gothic. Your blog shows them too.
- **Pictures:** Paste a screenshot or drop a file. They're uploaded when you send the post.
- **Autosave:** Works offline. Posts are saved in `Documents/g-writer` on your computer.
- **Drafts and publishing:** Set tags, feature image, visibility, URL and excerpt. You can also edit published posts.
- **Conflict warnings:** If a post was changed on the web, the app asks what to do instead of overwriting it.
- **AI (optional):** Chat with Claude, ChatGPT, Gemini or a local AI in the side panel to polish your post and get drafts, translations, titles and tags.
- **Appearance:** Light and dark, Korean and English.

## Requirements

- Windows 10/11 (x64) or macOS (Intel)
- A Ghost blog and an administrator account. Tested with Ghost 6.85.

## Install

Download from [Gitea releases](https://gitea.nurilab.pe.kr/nuricom/g-writer/releases/latest) or [GitHub releases](https://github.com/zardkim/g-writer/releases/latest). The files are identical.

| Computer | File |
|---|---|
| Windows | `x64.exe` (or `x64.zip` to run without installing) |
| Mac, Intel | `mac-x64.dmg` |

Files for Apple Silicon Macs stop at 0.6.1. Later versions need the Intel file running under Rosetta, which we haven't tested.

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
- The Apple Silicon app (0.6.1 and earlier) won't get new versions. Even if it says it's up to date, you need to install the Intel version yourself from 0.6.2 on.
- If the app can't replace itself, for example when you use `x64.zip` or keep the Mac app where it can't be changed, the button opens the download page.

## Connect your blog

A setup wizard opens the first time you start the app. Have your blog address and an Admin API key ready.

1. In Ghost Admin, open **Settings → Integrations**.
2. Choose **Add custom integration** and name it `g-writer`.
3. Copy the **Admin API key**.
4. Enter the blog address and the key in the wizard and choose **Connect**. A message tells you the result.

You can write without connecting. To connect later or change the connection, use **Blog account → Connect blog**.

## Connecting the AI

The AI is optional. Choose any of these; you can connect several and switch between them.

| AI | What you need | Cost |
|---|---|---|
| Claude | [Claude API key](https://platform.claude.com/keys/api-keys) | Pay for what you use. API credits included in Max, Ultra and Team plans also work |
| ChatGPT plan | A ChatGPT Plus or Pro account. Sign in with your browser | Your plan's allowance |
| ChatGPT API | [OpenAI API key](https://platform.openai.com/api-keys) | Pay for what you use |
| Gemini | [Gemini API key](https://aistudio.google.com/apikey) | Free (Google uses what you send to improve its products), or pay for what you use |
| Local AI | A server with an OpenAI-compatible API, such as [Ollama](https://ollama.com/download) or [LM Studio](https://lmstudio.ai/) | None |

You can't sign in with a Claude or Gemini subscription. Those need an API key in this app.

1. Click **AI** on the **Home** tab and open **AI settings**.
2. Choose the AI, read what is sent, agree and click **Connect**. The window explains how to get the key or address.
3. Select some text and click **Polish**, or ask your own question. Answers go into your post only when you click **Replace selection** or **Insert below**.

Change the model in AI settings. Costs shown are estimates, so check the provider's billing page for actual charges. If a local AI forgets the start of a long post, raise the context length on its server.

## Privacy

- The API key gives access to member data as well as posts. The app encrypts it with your operating system's secure storage and keeps it only on this computer.
- The app talks to the blog you connect and collects no usage data. It also asks GitHub whether there's a new version, which you can turn off in Options. Embeds in a post, such as videos, may load content from their own sites.
- If you choose a font, the app and your readers' browsers download it from [Bunny Fonts](https://fonts.bunny.net), the same service Ghost's own font settings use.
- If you connect the AI, your questions, the chat, your tone setting, and the title and text you choose (including link addresses and picture descriptions) are sent to the company behind the AI you chose (Anthropic, OpenAI or Google) or to the local server you set. If you switch AIs, that post's chat goes to the new one too. Suggested details also send the whole post and your blog's tag names. Your blog's API key, member data, pictures and files, and other posts are never sent. API keys and the ChatGPT sign-in are encrypted with your operating system's secure storage. Chat history is kept only in the post folder on this computer.

## Known limits

- On Mac, the icon shown while the app is closed follows the icon style in System Settings on macOS 26 and later. Earlier versions show the light icon.
- Text inside the editor's cards comes from Ghost and is always in English.
- The font and text size apply to the whole post, because Ghost doesn't store them for part of the text. To make part of it larger, use Heading 1-3.
- They show on the post's page on your blog, but not in newsletters or in themes that don't use Ghost's standard `gh-content` name.
- Tables go in a Markdown card.
- Scheduling and preview aren't available yet.

## Development

See the [wiki](https://gitea.nurilab.pe.kr/nuricom/g-writer/wiki) (in Korean) for setup, architecture and releases. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). The [Koenig](https://github.com/TryGhost/Koenig) editor and [Electron](https://github.com/electron/electron) are also MIT licensed. Licenses of all bundled software are in **File → About**.

g-writer is a personal project, not affiliated with the Ghost Foundation, Microsoft or the Open Live Writer project.
