#!/usr/bin/env node

import { Command } from "commander";
import { Octokit } from "@octokit/rest";
import chalk from "chalk";
import inquirer from "inquirer";
import ora from "ora";

const program = new Command();

interface PR {
  number: number;
  title: string;
  head: { ref: string };
  base: { ref: string };
  user: { login: string } | null;
  created_at: string;
  mergeable_state?: string;
  labels: { name: string }[];
}

function getOctokit(): Octokit {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (!token) {
    console.error(chalk.red("Error: GITHUB_TOKEN or GH_TOKEN env var required"));
    process.exit(1);
  }
  return new Octokit({ auth: token });
}

async function listPRs(owner: string, repo: string, opts: { base?: string; limit: number }) {
  const octokit = getOctokit();
  const spinner = ora("Fetching PRs...").start();

  try {
    const { data: prs } = await octokit.pulls.list({
      owner,
      repo,
      state: "open",
      base: opts.base,
      per_page: opts.limit,
      sort: "created",
      direction: "desc",
    });

    spinner.stop();

    if (prs.length === 0) {
      console.log(chalk.yellow("No open PRs found."));
      return;
    }

    console.log(chalk.bold(`\n${prs.length} open PRs for ${owner}/${repo}:\n`));
    
    for (const pr of prs) {
      const age = Math.floor((Date.now() - new Date(pr.created_at).getTime()) / 86400000);
      const ageStr = age === 0 ? "today" : `${age}d ago`;
      const labels = pr.labels.map((l) => chalk.cyan(`[${l.name}]`)).join(" ");
      console.log(
        `  ${chalk.green(`#${pr.number}`)} ${pr.title} ${labels}` +
        `\n    ${chalk.dim(`${pr.head.ref} → ${pr.base.ref} | ${ageStr}`)}`
      );
    }
    console.log();
  } catch (err: any) {
    spinner.fail(err.message);
  }
}

async function batchMerge(owner: string, repo: string, opts: { base?: string; dryRun: boolean; method: string }) {
  const octokit = getOctokit();
  const spinner = ora("Fetching PRs...").start();

  const { data: prs } = await octokit.pulls.list({
    owner,
    repo,
    state: "open",
    base: opts.base,
    per_page: 100,
    sort: "created",
    direction: "asc",
  });

  spinner.stop();

  if (prs.length === 0) {
    console.log(chalk.yellow("No open PRs found."));
    return;
  }

  const choices = prs.map((pr) => ({
    name: `#${pr.number} - ${pr.title} (${pr.head.ref})`,
    value: pr.number,
    checked: false,
  }));

  const { selected } = await inquirer.prompt([
    {
      type: "checkbox",
      name: "selected",
      message: "Select PRs to merge:",
      choices,
      pageSize: 20,
    },
  ]);

  if (selected.length === 0) {
    console.log(chalk.yellow("No PRs selected."));
    return;
  }

  const { confirm } = await inquirer.prompt([
    {
      type: "confirm",
      name: "confirm",
      message: `Merge ${selected.length} PRs${opts.dryRun ? " (DRY RUN)" : ""}?`,
      default: false,
    },
  ]);

  if (!confirm) {
    console.log(chalk.yellow("Cancelled."));
    return;
  }

  let merged = 0;
  let failed = 0;

  for (const prNumber of selected) {
    const pr = prs.find((p) => p.number === prNumber)!;
    const mergeSpinner = ora(`Merging #${prNumber}: ${pr.title}`).start();

    if (opts.dryRun) {
      mergeSpinner.succeed(chalk.dim(`[DRY RUN] Would merge #${prNumber}`));
      merged++;
      continue;
    }

    try {
      await octokit.pulls.merge({
        owner,
        repo,
        pull_number: prNumber,
        merge_method: opts.method as any,
      });
      mergeSpinner.succeed(`Merged #${prNumber}: ${pr.title}`);
      merged++;
    } catch (err: any) {
      mergeSpinner.fail(`Failed #${prNumber}: ${err.message}`);
      failed++;
    }
  }

  console.log(
    chalk.bold(`\nResults: ${chalk.green(`${merged} merged`)}, ${chalk.red(`${failed} failed`)}`)
  );
}

async function reviewPR(owner: string, repo: string, prNumber: number) {
  const octokit = getOctokit();
  const spinner = ora("Fetching PR details...").start();

  const { data: pr } = await octokit.pulls.get({ owner, repo, pull_number: prNumber });
  const { data: files } = await octokit.pulls.listFiles({ owner, repo, pull_number: prNumber, per_page: 100 });
  const { data: checks } = await octokit.checks.listForRef({
    owner,
    repo,
    ref: pr.head.sha,
  });

  spinner.stop();

  console.log(chalk.bold(`\n#${pr.number}: ${pr.title}\n`));
  console.log(`  ${chalk.dim("Branch:")} ${pr.head.ref} → ${pr.base.ref}`);
  console.log(`  ${chalk.dim("Author:")} ${pr.user?.login || "unknown"}`);
  console.log(`  ${chalk.dim("State:")} ${pr.mergeable_state || "unknown"}`);
  console.log(`  ${chalk.dim("Mergeable:")} ${pr.mergeable ? chalk.green("yes") : chalk.red("no")}`);
  console.log(`  ${chalk.dim("Files:")} ${files.length} changed`);
  console.log(`  ${chalk.dim("Additions:")} ${chalk.green(`+${pr.additions}`)} ${chalk.dim("Deletions:")} ${chalk.red(`-${pr.deletions}`)}`);

  if (checks.check_runs.length > 0) {
    console.log(`  ${chalk.dim("Checks:")}`);
    for (const check of checks.check_runs) {
      const icon = check.conclusion === "success" ? chalk.green("✓") : check.conclusion === "failure" ? chalk.red("✗") : chalk.yellow("●");
      console.log(`    ${icon} ${check.name}`);
    }
  }

  console.log(`\n  ${chalk.dim("Files changed:")}`);
  for (const file of files.slice(0, 20)) {
    const statusIcon = file.status === "added" ? chalk.green("+") : file.status === "removed" ? chalk.red("-") : chalk.yellow("~");
    console.log(`    ${statusIcon} ${file.filename} (${chalk.green(`+${file.additions}`)}/${chalk.red(`-${file.deletions}`)})`);
  }
  if (files.length > 20) {
    console.log(chalk.dim(`    ... and ${files.length - 20} more files`));
  }

  const { action } = await inquirer.prompt([
    {
      type: "list",
      name: "action",
      message: "What do you want to do?",
      choices: [
        { name: "Merge (squash)", value: "squash" },
        { name: "Merge (merge commit)", value: "merge" },
        { name: "Merge (rebase)", value: "rebase" },
        { name: "Close PR", value: "close" },
        { name: "Skip", value: "skip" },
      ],
    },
  ]);

  if (action === "skip") return;

  if (action === "close") {
    await octokit.pulls.update({ owner, repo, pull_number: prNumber, state: "closed" });
    console.log(chalk.yellow(`Closed #${prNumber}`));
    return;
  }

  const mergeSpinner = ora(`Merging #${prNumber}...`).start();
  try {
    await octokit.pulls.merge({ owner, repo, pull_number: prNumber, merge_method: action });
    mergeSpinner.succeed(`Merged #${prNumber} via ${action}`);
  } catch (err: any) {
    mergeSpinner.fail(err.message);
  }
}

program
  .name("pr-merger")
  .description("Batch review and merge GitHub PRs")
  .version("1.0.0");

program
  .command("list <repo>")
  .description("List open PRs (format: owner/repo)")
  .option("-b, --base <branch>", "Filter by base branch")
  .option("-l, --limit <n>", "Max PRs to show", "50")
  .action(async (repo: string, opts) => {
    const [owner, name] = repo.split("/");
    if (!owner || !name) {
      console.error(chalk.red("Format: owner/repo"));
      process.exit(1);
    }
    await listPRs(owner, name, { base: opts.base, limit: parseInt(opts.limit) });
  });

program
  .command("merge <repo>")
  .description("Interactive batch merge (format: owner/repo)")
  .option("-b, --base <branch>", "Filter by base branch")
  .option("-m, --method <method>", "Merge method: merge|squash|rebase", "squash")
  .option("--dry-run", "Simulate without merging")
  .action(async (repo: string, opts) => {
    const [owner, name] = repo.split("/");
    if (!owner || !name) {
      console.error(chalk.red("Format: owner/repo"));
      process.exit(1);
    }
    await batchMerge(owner, name, { base: opts.base, dryRun: opts.dryRun, method: opts.method });
  });

program
  .command("review <repo> <pr>")
  .description("Review a single PR with details (format: owner/repo)")
  .action(async (repo: string, pr: string) => {
    const [owner, name] = repo.split("/");
    if (!owner || !name) {
      console.error(chalk.red("Format: owner/repo"));
      process.exit(1);
    }
    await reviewPR(owner, name, parseInt(pr));
  });

program.parse();
