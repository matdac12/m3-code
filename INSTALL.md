# Install this frontend

> [!WARNING]
> A custom frontend has full access to your T3 Code desktop app: your conversations, your projects, your connected environments, and commands with your permissions. Only install it if you trust the source.

For a person or a coding agent. This is a personal build of the T3 Code interface, based on [refurnish](https://github.com/maria-rcks/refurnish). It is built on each machine from this repo.

Do not use refurnish's own installer or `update.sh` here: they install the original, without the changes in this repo.

## You need

- The **Nightly** version of [T3 Code](https://t3.codes/download).
- Git. The repo is public, so no GitHub sign-in is needed.
- [Vite+](https://viteplus.dev/guide/), the `vp` command. Check with `vp --version`. If it is missing, install it and open a new terminal:
  - macOS and Linux: `curl -fsSL https://vite.plus | bash`
  - Windows (PowerShell): `irm https://vite.plus/ps1 | iex`

## Install

Pick a folder that can stay where it is, because T3 Code loads the build from there. On Windows, use a short path such as `C:\dev`.

```sh
git clone -c core.longpaths=true https://github.com/matdac12/m3-code.git
cd m3-code
vp install --filter "@t3tools/web..."
cd apps/web
vp build
```

The filter installs only what the interface needs, not the mobile and desktop tooling.

`core.longpaths` matters only on Windows, where some file paths here are too long without it.

The build is ready when `apps/web/dist/index.html` exists.

## Turn it on

The person does this in T3 Code. Agent: stop here and give them the full path of `apps/web/dist`.

1. Choose **View > Use Custom Frontend…**. On Windows and Linux, press Alt to show the menu.
2. Pick the `apps/web/dist` folder.
3. Choose **Trust and Use**.

## Cloudbreaker theme

Optional. [Cloudbreaker](https://github.com/Haaris-7/Cloudbreaker) is a dark theme by Haaris-7 (MIT). The copy in `themes/cloudbreaker` adds blue status icons in the sidebar and draws the fade at the top of a chat in a lighter way, so scrolling takes less graphics work. The background photo is not in this repo; it comes from the theme gallery.

Put both files in `.t3/userdata/themes` in your home folder, or in the `themesDir` that `t3_theme_read` returns. Keep both names, and back up any `cloudbreaker` files already there.

Windows (PowerShell), from the `m3-code` folder:

```powershell
$themes = "$HOME\.t3\userdata\themes"
New-Item -ItemType Directory -Force $themes | Out-Null
Invoke-WebRequest https://fursonek.github.io/t3code-themes/themes/cloudbreaker.webp -OutFile "$themes\cloudbreaker.webp"
Copy-Item themes\cloudbreaker\cloudbreaker.json $themes
```

macOS and Linux:

```sh
mkdir -p ~/.t3/userdata/themes
curl -fsSL -o ~/.t3/userdata/themes/cloudbreaker.webp https://fursonek.github.io/t3code-themes/themes/cloudbreaker.webp
cp themes/cloudbreaker/cloudbreaker.json ~/.t3/userdata/themes/
```

SHA-256 of the photo this was made with: `33fa48c34d0d52e002237e948c3c73bb135d8dc11b313eaa135e80854eae1438`.

Then choose **Cloudbreaker** in **Settings > Appearance**. An agent running inside T3 Code can do it with `t3_theme_set` and `themeId: "cloudbreaker"`.

## Update

From the `m3-code` folder:

```sh
git pull
vp install --filter "@t3tools/web..."
cd apps/web
vp build
```

Then reload the T3 Code window.

## Go back

**View > Restore Bundled Frontend** brings back T3 Code's own interface.

## Notes for agents

- Only build. Do not start a server. In `~/.t3`, write only the two theme files. [Cloud agents](docs/cloud-agents.md) is a separate setup with its own file.
- Built and used on macOS and Windows 11. Not tested on Linux yet. If a step fails, report the exact error before changing code.
