@AGENTS.md

## Maria's changes

This is a personal build of [refurnish](https://github.com/maria-rcks/refurnish) by Maria (`origin`). When she changes something on `main`, bring it into `custom` too, without asking first.

- When you work on this repo, run `git fetch origin` and look for commits on `origin/main` that `custom` lacks. There is no scheduled check.
- Use `git cherry-pick -x`. The two branches share no history, so do not merge or rebase. Compare the files, not only the commits: our own merged PRs are usually on `custom` already.
- Other agents may be working in this checkout. Leave their uncommitted files alone.
- If her change conflicts with one of our customizations, ask before choosing.
