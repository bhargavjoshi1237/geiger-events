---
name: app-review
description: Review the whole Geiger Events app for bugs, security holes and rough spots in the user experience, then fix what is safe to fix. Use when the user asks for an app review, an internal review, an audit, or "find flaws". For a review of one diff or pull request use /code-review instead.
---

# App review

Fix what you can prove, report what needs a decision. Never commit, push or run a migration on the real database as part of a review.

This repository is public. Unfixed security problems go in `.superpowers/reviews/<date>.md` (git-ignored), never in tracked files, commit messages or issues.

## 1. Start from the last review

Read the newest file in `.superpowers/reviews/`. Its open list is the first thing to recheck. Record the lint and test results before changing anything, so later failures can be told apart from old ones.

## 2. Follow the money and the data

Walk each path end to end, reading the code at every step:

1. **Buying:** event page, checkout, `app/api/checkout`, Stripe webhook, `buy_ticket`, ticket email, buyer portal, check-in. Is the price, stock, discount and approval decided on the server? What happens if the buyer pays twice, pays late, or closes the tab?
2. **API routes:** who can call it, what does it trust from the request, does the service key bypass row security, can it be made to fetch or email anything?
3. **Database:** which tables and functions can a signed-out visitor reach? Does each function check project access?
4. **Organiser screens:** does every save report a failure and undo itself? Do two open editors overwrite each other? Does each button do what its message says?
5. **Every setting:** search for where it is read. A switch nothing reads is a bug.

## 3. Look at it as the person using it

Empty, loading, failed and very long states. Failed loads must not look like an empty list (`LoadError`, `useLoadRetry`). No invented dates, prices or numbers. Money in the event's currency, dates in the event's day. Labels and messages say what really happened.

## 4. Prove it

- A small `node --test` file beside any changed rule about money, access or stock.
- Database changes: `.superpowers/review-kit` replays every migration in an in-memory Postgres. Run `npm install` there once, then `node db.mjs` (all apply), `node audit.mjs` (what signed-out visitors can reach), `node ambig.mjs` (output names that clash with column names) and `node verify.mjs` (behaviour). If the folder is missing, rebuild it with `@electric-sql/pglite`.
- `node .superpowers/review-kit/imports.mjs` lists imports in changed files that point at nothing; lint does not catch those.
- Lint the changed folders, then run every test file.

## 5. Report

Update `.superpowers/reviews/<date>.md` with: fixed, needs the user (deploy order, secrets, `db:push`), open problems, product decisions. In the reply, lead with what the user must do and anything not checked live.
