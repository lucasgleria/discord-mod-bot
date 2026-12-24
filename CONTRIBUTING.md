# Contributing

Everything in this repository is in English: code, comments, commits, docs and bot messages.

## Run it locally

You need Node.js 24 and Git.

```bash
git clone https://github.com/lucasgleria/discord-mod-bot.git
cd discord-mod-bot
npm ci
```

Copy `.env.example` to `.env` and fill in the token and IDs of **your own** dev bot. Each developer uses their own bot application, so two running copies never answer the same command.

| Command | What it does |
|---|---|
| `npm run dev` | Runs the bot and restarts it when a file changes |
| `npm run check` | Lint, typecheck and tests: run it before every PR |
| `npm run format` | Fixes formatting and safe lint problems |
| `npm run test:watch` | Re-runs tests while you work |
| `npm run build` | Bundles the bot into `dist/` |
| `npm run db:generate` | Creates a migration after a schema change |

## Branches and commits

- Never commit directly to `main`. Create one branch per task: `p1/<task-id>-<slug>` or `p2/<task-id>-<slug>`, for example `p2/f7-duration-utils`.
- Use [Conventional Commits](https://www.conventionalcommits.org): `feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`.

## Pull requests

1. Run `npm run check` until it passes.
2. Open a PR and fill in the template.
3. The **other person** reviews and approves it. CI must be green.
4. Squash-merge and delete the branch.

Check the [ownership map](docs/planning/02-roadmap.md#ownership-map-who-edits-which-folders) before editing a folder that belongs to the other person.

## Database migrations

All tables are created in task F8. If a later task changes `src/db/schema.ts`, run `npm run db:generate` in that branch and commit the result. If both people changed the schema at once, whoever merges second deletes their generated migration, rebases on `main` and generates it again.

## Secrets

Never commit `.env`, `data/` or tokens. This repository is public: if a token is ever pushed, reset it immediately in the [Discord Developer Portal](https://discord.com/developers/applications). Deleting the commit is not enough.
