# m3-code

My personal version of [refurnish](https://github.com/maria-rcks/refurnish) by Maria, a different interface for the [T3 Code](https://t3.codes) desktop app. Your threads, agents and settings stay as they are.

This is unofficial. It is based on T3 Code's source code, and it is not affiliated with, endorsed by or maintained by T3 Tools, Inc.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/app-dark.webp">
  <img src="docs/app-light.webp" alt="A thread in refurnish. The sidebar groups threads into Needs you and Working, and a card beside the chat shows the branch, the changes and how much of each limit is left.">
</picture>

<!-- video: when it is ready, drag the mp4 into this file in GitHub's web editor and leave the link it makes alone on this line -->

## What this version adds

- **Captain threads.** A thread whose title starts with "TRACER" leads its project in the sidebar. Every thread stays in the project it runs in, and there it hangs as a branch below the thread that launched it. A thread you start yourself stands on its own.
- **Row marks.** Each thread row in a project folder starts with its machine and provider icons, and shows its status as a symbol. Hover the row to read the status.
- **Work map.** A side panel that shows where each of a tracer's workers stands, through review, fixes and merge. It lists them by project, the tracer's own first.
- **Cloud workers.** The workers a tracer runs on claude.ai list in the sidebar in the project they work on, under their tracer when it is there too, each with its status and a short summary. A click opens the session. The tracer keeps the list in `~/.t3/cloud-workers`. Set it up with [Cloud agents](docs/cloud-agents.md).
- **Step names.** The bubble above the text box names what the agent is doing, for example "Running: Run the web tests", instead of "Working".
- **Moving marks.** The bubble has a small mark that moves differently for thinking, looking things up, running a command and editing. The ring on a working row in the sidebar turns. They stand still when your system asks for less motion.
- **Context size.** A tracer's row shows how many tokens its context holds.
- **Your own issue dashboard.** Give T3 Code the address of a web page in Settings, General, Sidebar, and the Issues button shows that page beside your threads instead of the built-in list. Links to a single issue still open in T3 Code.
- **Fixes for see-through themes**, such as [Cloudbreaker](INSTALL.md#cloudbreaker-theme).

## What refurnish changes

T3 Code's own interface is on the left, refurnish on the right.

**Approvals, questions and secrets wait right above the composer.**

![Left: the approval is a card in the middle of the chat. Right: it sits directly above the composer.](docs/approval.webp)

**Each row in the sidebar says what the thread is waiting for.**

![Left: a row says Approval. Right: the row shows the command that needs approval, and the one below shows the question.](docs/sidebar.webp)

**The details card shows what is left of your session, your week and the context.**

![Left: the card has a row for Finder and one for scripts. Right: Finder is a button, and session, weekly and context limits have rows.](docs/details.webp)

**An error shows up once.**

![Left: the same error is in the chat and in a notice that covers the message. Right: it is only in the chat.](docs/error.webp)

Also:

- Working threads stay in view instead of starting folded away.
- Settings open beside your threads, not over them.
- The side panel lists only what you can open right now, and the button that opens it stays put.

## Install and update

Follow [INSTALL.md](INSTALL.md), not refurnish's installer, which installs the original.

Captain threads, row marks and cloud workers need **Settings > Labs > Boring sidebar (group by project)**.

## Go back

**View > Restore Bundled Frontend** brings T3 Code's own interface back, even if this one is stuck.

## Source

Based on [maria-rcks/refurnish](https://github.com/maria-rcks/refurnish) at `37903438`, with later changes from its `main` picked in. The interface lives in [`apps/web`](apps/web). The other folders are T3 Code, and their docs describe T3 Code.

## Report a problem

[Open an issue here](https://github.com/matdac12/m3-code/issues), not in refurnish, unless the original has the same bug.

If a bug is still there after **View > Restore Bundled Frontend**, it belongs to [T3 Code](https://github.com/pingdotgg/t3code/issues).

## License

[MIT](LICENSE). [THIRD-PARTY.md](THIRD-PARTY.md) names what comes from others.
