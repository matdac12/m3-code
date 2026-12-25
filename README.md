<picture>
  <source media="(prefers-color-scheme: dark)" srcset="logo/wordmark-dark.svg">
  <img src="logo/wordmark-light.svg" alt="refurnish" height="56">
</picture>

A different interface for the [T3 Code](https://t3.codes) desktop app. Your threads, agents and settings stay as they are.

refurnish is unofficial: it is based on T3 Code's source code, but it is not affiliated with, endorsed by or maintained by T3 Tools, Inc.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/app-dark.webp">
  <img src="docs/app-light.webp" alt="A thread in refurnish. The sidebar groups threads into Needs you and Working, and a card beside the chat shows the branch, the changes and how much of each limit is left.">
</picture>

<!-- video: when it is ready, drag the mp4 into this file in GitHub's web editor and leave the link it makes alone on this line -->

## What is different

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

This is a personal build with its own changes. Follow [INSTALL.md](INSTALL.md), not refurnish's installer, which installs the original.

## Go back

**View > Restore Bundled Frontend** brings T3 Code's own interface back, even if this one is stuck.

## Source

Based on [maria-rcks/refurnish](https://github.com/maria-rcks/refurnish) at `37903438`. The interface lives in [`apps/web`](apps/web). The other folders are T3 Code, and their docs describe T3 Code.

## Report a problem

[Report a bug](https://github.com/maria-rcks/refurnish/issues/new?template=bug.yml) or [share an idea](https://github.com/maria-rcks/refurnish/issues/new?template=idea.yml).

If a bug is still there after **View > Restore Bundled Frontend**, it belongs to [T3 Code](https://github.com/pingdotgg/t3code/issues).

## License

[MIT](LICENSE). [THIRD-PARTY.md](THIRD-PARTY.md) names what comes from others.
