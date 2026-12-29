# Villotty

> Type in the terminal like you type everywhere else.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/EzeVillo/villotty?label=release)](https://github.com/EzeVillo/villotty/releases/latest)

**English** · [Español](README.es.md) · [Website](https://villotty.ezevillo.com/)

Villotty opens your usual shell (PowerShell, bash, zsh) and puts a text box below it, like the one in any chat app. Select with the mouse and type over it, <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes, <kbd>Ctrl</kbd>+<kbd>V</kbd> pastes. What you type reaches the shell right away.

It's free, open source, and doesn't ask for an account.

![Villotty: a git command is typed in the text box, part of it is selected with the mouse and typed over, Ctrl+Z undoes it and Enter runs it](docs/demo-en.gif)

## Why

In a regular terminal, text doesn't behave like it does everywhere else on your computer: clicking doesn't move the cursor, selecting and typing doesn't replace anything, <kbd>Ctrl</kbd>+<kbd>C</kbd> stops the program, and pasting depends on the terminal. If you spend hours typing commands, or chatting with an AI assistant in the terminal, that gets tiring.

Villotty doesn't replace your shell: it shows it as it is and gives you a comfortable place to type.

## What you can do

- **Type like in any text field.** Click to move the cursor, select and type over, <kbd>Ctrl</kbd>+<kbd>Z</kbd>, <kbd>Ctrl</kbd>+<kbd>V</kbd>, <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line.
- **Pick suggestions with the mouse.** When a program shows options (PowerShell completion, Claude Code's `/` commands, `@` files), Villotty also shows them in a menu next to the box.
- **Use vim, htop or Claude Code as they are.** Direct mode (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd>) sends every key to the program. For menus you drive with the arrow keys, it turns on by itself.
- **Drop files and paste images.** Drag a file onto the window and its path shows up in the box. Paste a screenshot with <kbd>Ctrl</kbd>+<kbd>V</kbd>: Villotty saves it to a temporary file and types the path, which programs like Claude Code attach.
- **Copy answers without the borders.** When you copy text from programs that draw boxes, Villotty removes the borders and joins the paragraphs back.
- **Open a folder with a right-click.** On Windows, right-click a folder and choose “Open with Villotty”, like Git Bash. On Windows 11 it's under “Show more options”.
- **Open it from any terminal.** Type `villotty` to open Villotty in the current folder, or `villotty <folder>` for another one. The Windows installer and the Linux `.deb` add the command; on Mac, choose **Install the “villotty” command…** in the app menu.
- **Tabs**, each with its own shell, and the interface in English or Spanish.

## Download

| System | Download |
| --- | --- |
| Windows 10 or 11 | [Installer](https://github.com/EzeVillo/villotty/releases/latest/download/Villotty-Setup-x64.exe) · [Portable (.zip)](https://github.com/EzeVillo/villotty/releases/latest/download/Villotty-win-x64.zip) |
| Mac with Apple Silicon (M1 or later) | [.dmg](https://github.com/EzeVillo/villotty/releases/latest/download/Villotty-mac-arm64.dmg) |
| Mac with Intel | [.dmg](https://github.com/EzeVillo/villotty/releases/latest/download/Villotty-mac-x64.dmg) |
| Linux x86-64 | [AppImage](https://github.com/EzeVillo/villotty/releases/latest/download/Villotty-linux-x86_64.AppImage) · [.deb](https://github.com/EzeVillo/villotty/releases/latest/download/villotty_amd64.deb) |

**First time on a Mac:** the app isn't signed for macOS, so macOS blocks it. Open it from *System Settings → Privacy & Security → Open Anyway*. If it says the app is damaged, run `xattr -cr /Applications/Villotty.app` in Terminal.

**On Windows:** the installer adds “Open with Villotty” to the folder right-click menu and the `villotty` command to your user PATH. The uninstaller removes both.

**On Linux:** make the AppImage executable (`chmod +x`) and open it.

## FAQ

**Does it use AI or send data?** No. What you type goes straight to your shell and never leaves your computer. The only thing Villotty checks online is whether there's a new version, on GitHub, without sending anything of yours.

**Does it update itself?** With the Windows installer and the AppImage, yes: it downloads the new version and asks you to restart; if you leave it for later, it installs when you close it. On a Mac, with the .zip and with the .deb, it tells you and opens the download page. When an update is important, the app asks you to install it before going on.

**Does it work with Claude Code and other terminal programs?** Yes. Villotty has nothing built for any particular program: it reads what the program shows on screen, so it works with any of them.

**What if a suggestion doesn't show up in the menu?** You still see it in the terminal, drawn by the program, and you can pick it in direct mode. Villotty never deletes what it couldn't read: it tells you.

## Support the project

Villotty is free. If it helps you:

- give it a [star on GitHub](https://github.com/EzeVillo/villotty);
- [report a bug](https://github.com/EzeVillo/villotty/issues/new?template=bug_report.yml) when something doesn't work;
- or support it as a [sponsor](https://github.com/sponsors/EzeVillo).

The same links are in the app, under *Settings → Support*.

## License

[MIT](LICENSE).

## Development

Villotty is built with Electron, xterm.js and node-pty. The design is in [docs/spec.md](docs/spec.md), the roadmap in [docs/plan.md](docs/plan.md) and the code rules in [AGENTS.md](AGENTS.md) (all in Spanish).

```sh
npm install
npm run dev     # the app in development mode
npm test        # core tests
```
