# PR Merger 🔀

Interactive CLI tool for batch reviewing and merging GitHub Pull Requests.

## Why?

When you have 100+ open PRs (like after a productive night shift), reviewing and merging them one by one through the GitHub UI is painful. This tool lets you:

- **List** all open PRs with age and labels
- **Batch merge** multiple PRs at once with interactive selection
- **Review** individual PRs with file changes, checks, and merge options
- **Filter** by base branch (e.g., only `staging/1.2.9` PRs)

## Install

```bash
npm install -g pr-merger
# or
npx pr-merger
```

## Usage

```bash
# Set your GitHub token
export GITHUB_TOKEN=ghp_xxx
# or use GH_TOKEN (gh CLI compatible)

# List open PRs
pr-merger list jeremyplt/shinobiapp
pr-merger list jeremyplt/shinobiapp --base staging/1.2.9

# Batch merge with interactive selection
pr-merger merge jeremyplt/shinobiapp --base staging/1.2.9
pr-merger merge jeremyplt/shinobiapp --method squash --dry-run

# Review a specific PR
pr-merger review jeremyplt/shinobiapp 199
```

## Merge Methods

- `squash` (default) - Squash and merge
- `merge` - Create a merge commit
- `rebase` - Rebase and merge

## Requirements

- Node.js 18+
- GitHub token with `repo` scope
