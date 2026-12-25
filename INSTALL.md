# Install this frontend

For a person or a coding agent. This is a personal build of the T3 Code interface, based on [refurnish](https://github.com/maria-rcks/refurnish). It is built on each machine from this repo.

Do not use refurnish's own installer or `update.sh` here: they install the original, without the changes in this repo.

## You need

- The **Nightly** version of [T3 Code](https://t3.codes/download).
- Git, signed in to a GitHub account that can open this private repo (`gh auth login`, then `gh auth setup-git`).
- [Vite+](https://viteplus.dev/guide/), the `vp` command. Check with `vp --version`. If it is missing, install it and open a new terminal:
  - macOS and Linux: `curl -fsSL https://vite.plus | bash`
  - Windows (PowerShell): `irm https://vite.plus/ps1 | iex`

## Install

Pick a folder that can stay where it is, because T3 Code loads the build from there. On Windows, use a short path such as `C:\dev`.

```sh
git clone -c core.longpaths=true https://github.com/matdac12/refurnish-captain.git
cd refurnish-captain
vp install
cd apps/web
vp build
```

`core.longpaths` matters only on Windows, where some file paths here are too long without it.

The build is ready when `apps/web/dist/index.html` exists.

## Turn it on

The person does this in T3 Code. Agent: stop here and give them the full path of `apps/web/dist`.

1. Choose **View > Use Custom Frontend…**. On Windows and Linux, press Alt to show the menu.
2. Pick the `apps/web/dist` folder.
3. Choose **Trust and Use**.

## Update

From the `refurnish-captain` folder:

```sh
git pull
vp install
cd apps/web
vp build
```

Then reload the T3 Code window.

## Go back

**View > Restore Bundled Frontend** brings back T3 Code's own interface.

## Notes for agents

- Only build. Do not start a server, and do not touch T3 Code's data in `~/.t3`.
- Built and used on macOS. Not tested on Windows or Linux yet. If a step fails there, report the exact error before changing code.
