@AGENTS.md

## Maria's changes

This is a personal build of [refurnish](https://github.com/maria-rcks/refurnish) by Maria. Her repo is the `maria` remote (fetch only); `origin` is our own repo. When she changes something on her `main`, bring it into our `main` too, without asking first.

- When you work on this repo, run `git fetch maria` and look for commits on `maria/main` that our `main` lacks. If the remote is missing, add it: `git remote add --no-tags maria https://github.com/maria-rcks/refurnish.git`. There is no scheduled check.
- Use `git cherry-pick -x`. The two branches share no history, so do not merge or rebase. Compare the files, not only the commits: our own merged PRs are usually on our `main` already.
- Other agents may be working in this checkout. Leave their uncommitted files alone.
- If her change conflicts with one of our customizations, ask before choosing.
