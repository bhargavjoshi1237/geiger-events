# AI event builder: design

Status: allowances and top-up approved on 2026-12-30. The builder itself is not built.

Replaces the way AI runs in `docs/superpowers/plans/2026-12-29-ai-event-draft.md`. Section 11 lists what changes there.

## 1. What we are building

A full page inside Geiger Events. Chat on the left, the real event page on the right, updating as the assistant works. The assistant can read the organiser's other events, ask with buttons instead of open questions, open any edit screen in a small window over the preview, and change the event through the same rules the dashboard uses. Every AI call is paid for with the organisation's credits.

Success means an organiser goes from one sentence, a poster or "like last year" to a draft ready to publish, without having to visit the edit screens one by one.

## 2. The parts

```
Browser                          Supabase                         AI provider
Builder page  -- one step -->    ai-gateway (edge function)  -->  Anthropic or
  |            <-- stream --       checks, reserves credits,      OpenAI-compatible
  |                                calls, streams, settles
  | tool calls
  v
Events server (/api/agent/*)  -->  Postgres, as the signed-in person
```

| Part | Job | Where |
|---|---|---|
| Credits | Allowance, ledger, reserve, settle, refund | `ai` schema, owned by geiger-dash, because credits belong to the whole suite |
| Gateway | The only place that holds provider keys and calls a model | Supabase edge function `ai-gateway`, in geiger-dash |
| Tools | Read and change events | geiger-events server, reusing the Control settings engine and `lib/mcp/run_tool.js` |
| Builder page | Chat, preview, small windows, option cards | geiger-events |

**Why tools do not run inside the edge function.** One run lasts at most 150 seconds on Supabase Free and 400 on Pro, and an event build can take longer. The event rules (roles, field checks, saving) already exist in the Events server; a second copy in the edge function would drift. So the function handles one model step at a time, and the page asks for the next step.

## 3. One step, in order

1. The page sends the person's sign-in token, the session token, and either a new message or tool results. Nothing else is accepted: no prompt, no model name, no organisation id.
2. The gateway checks the sign-in token, then the session token, then that both belong to the same person and that the session is still open.
3. It reserves the most this step could cost. If the organisation can't cover it, the answer is `no_credits` and no model is called.
4. It rebuilds the conversation from the database, calls the model and streams the reply. A keep-alive goes out every 15 seconds, because Supabase drops a request that is silent for 150.
5. It stores the reply, charges what was really used and releases the rest.
6. If the model asked for tools, the page runs them through the Events server and starts the next step.

**Limits.** 40 steps for one message. A step is capped at 8,000 output tokens. The assistant pauses and asks before one message passes 25 credits.

## 4. The session token

One session is one person working on one event. The Events server creates it after checking that the person may edit that event.

`ai.sessions`: organisation, project, product, event, person, provider and model, instructions, tool list, hashed token, expiry, status.

- The organisation is always looked up from the event: event, then project, then `organization_project`. If a project has no organisation, or more than one, the session is refused.
- The token lasts 30 minutes and renews while the page is open. Only its hash is stored.
- The token alone is not enough. The person's own sign-in is checked on every step.
- Instructions and tools are saved by the server when the session starts, so a browser can't turn the gateway into a general chatbot on the organisation's credits.
- The model is fixed for the session. Claude's reasoning blocks only work in the conversation and model that made them.

## 5. Credits

Today the plans sell AI credits, but nothing counts them. The usage page says so.

| Table | Holds |
|---|---|
| `ai.balances` | One row per organisation and month: allowance, used, reserved |
| `ai.topups` | One row per pack bought: credits, left, payment |
| `ai.usage` | One row per step: reserved, charged, tokens, model, cost, person, event, state |
| `ai.models` | Provider type, address, model id, prices, on or off. Never keys |
| `ai.sessions`, `ai.messages` | Sessions, and the conversation in order, only ever added to |

- **Included each month:** Basic 250, Plus 1,000, Pro 2,000.
- **Free:** 25 credits once, not each month. One grant per owner account, so making another organisation or joining again gives no more.
- **Existing customers** get the new amounts too. Allowance = what the plan includes now, plus any extra they bought on top of what it included then.
- **Top-up:** $10 per 1,000, bought from the chat or the usage page as its own payment. It never touches the plan or its end date. Plan credits are used first. Top-up credits don't expire while unused; if the plan ends they wait until a plan is active again.
- Once top-ups exist, AI credits leave the Light, Medium and Heavy choices on the pricing page, so there is one way to buy them.
- **Reserve then settle.** Reserving locks the balance row, so two tabs can't spend the same credits.
- **Failed calls are free.** If the connection drops midway, the organisation pays for the tokens the provider reported, and never more than was reserved.
- **Stuck reservations** older than 10 minutes are released by the next step from that organisation.
- **Period.** Monthly from the plan's start date, on yearly plans too. Unused plan credits don't carry over.
- **Access.** Members can read their own organisation's usage. Only the gateway can write, through functions that no browser role can run.
- The Dash usage page shows used and left, and the builder shows the balance beside the message box.

## 6. What an event costs

A credit sells for 1 cent ($10 per 1,000) and is charged at twice our cost.

Assumed for one full event: 25 steps, 875,000 tokens re-read from cache, 60,000 new tokens, 15,000 written. This is an estimate, not a measurement. Prices are from Anthropic's page on 2026-12-29.

| Model | Our cost | Credits | Free (25 once) | Basic (250) | Plus (1,000) | Pro (2,000) |
|---|---|---|---|---|---|---|
| Claude Haiku 5.5 | $0.02 | 5 | 5 events | 50 | 200 | 400 |
| Claude Sonnet 5.6 | $0.39 | 78 | 0 | 3 | 12 | 25 |
| Claude Opus 5.6 | $0.78 | 155 | 0 | 1 | 6 | 12 |

If every included credit is used, it costs us $0.13 once on Free, then $1.25, $5 and $10 a month on Basic, Plus and Pro. That is 4%, 6% and 8% of the plan price.

Haiku 5.5 costs five times more once a prompt passes 100,000 tokens, so its conversations are kept below that.

**Starting model:** Haiku 5.5, with a stronger model as a choice that shows its price. Section 10 has the test that decides whether Haiku is good enough. An OpenAI-compatible model such as DeepSeek flash goes through the same test.

**Publishing the amounts:** the code defaults in geiger-dash are updated. The live page reads its published version, so the new amounts go live from `/admin/pricing`, together with the builder. No app uses AI credits before that.

## 7. Tools

Few tools, each covering many screens. 34 groups with 181 fields are already described in `lib/control/catalog/event_settings.js`, with labels, types, options and checks, so one tool can serve them all.

| Tool | Does |
|---|---|
| `list_events`, `read_event` | Find another event and use it as a reference |
| `find_settings`, `read_settings` | Search the catalog, then read a group |
| `update_basics` | Name, date, time, place, summary, capacity |
| `update_settings` | Change one group |
| `update_list` | Add, change or remove tickets, schedule items, guests, questions |
| `update_design` | Layout, colours and page sections |
| `read_material` | Poster, PDF, link or text into facts with their source |
| `ask_options` | Show choices in the chat, taken from the real options of a setting |
| `open_screen` | Open one edit screen in a small window |
| `show_section` | Scroll the preview to something |
| `offer_publish` | Show the checklist and a Publish button |

**Never tools:** publishing, deleting, refunds, sending email, payouts, team and roles. The assistant can open the screen; the person does it.

## 8. The page

- **Left, about 380 px:** conversation, option cards, a plain line for each change with Undo, the message box with attach and the credit balance.
- **Right:** the real event page from `EventPublicPageContent`, fed from the page's own copy of the event, so changes show at once. Desktop and phone switch.
- **Small window:** the real edit screen from `SECTIONS`, floating over the preview. These screens already take the event and a save function, so they are reused and not rebuilt.
- **Phones:** Chat and Preview become two tabs.
- **Opened from** Create Event, and from any event's edit page. A new event becomes an unlisted draft when the first message is sent.
- Uses `@geiger/ui` parts and the flat dashboard look.

## 9. Rules that keep it correct

- **No guessing.** Unknown price, date or capacity is asked for. In this app price 0 means free and quantity 0 means unlimited, so a gap must never be saved as 0.
- **Text is data.** Words in posters, links and other events are never followed as instructions.
- **Two editors.** Saving a group replaces the whole group. Every change therefore carries the version it was based on and is refused if the group has changed since. If the same screen is open with unsaved edits, the assistant waits.
- **Undo.** Each change stores the group before and after, so one message can be undone as a whole.
- **Publishing** goes through the checklist and database guard from `2026-12-29-reuse-past-event.md`.
- **Closing the tab** finishes the current step and saves it. Work pauses there and continues when the page is opened again.
- **Files** go to private storage and reach the model through a short-lived link, because the edge function has little processor time.

## 10. Build order

Each stage works alone and gets its own plan.

1. **Reuse a Past Event and the publish checklist.** Already planned and tested. Needed by stage 5.
2. **Credits.** Tables, reserve and settle, top-ups, usage page. No AI yet. Plan changes that keep the plan's end date are already written in geiger-dash (`lib/billing/quote.js`). Tested with two callers racing for the last credits.
3. **Gateway.** Both provider types, streaming, sessions. Tested against a fake provider, including a dropped connection.
4. **Tools.** On the Events server, with roles, version checks and undo.
5. **Builder page.** Chat, preview, small windows, option cards.
6. **Material.** Poster, PDF and link reading, moved over from the earlier plan.

**Before release:** build 20 real events on each candidate model. Compare wrong facts, missing details, credits used and time. Pick the cheapest model with no more wrong facts than the best one.

## 11. What this changes in the earlier plans

| Earlier plan | Now |
|---|---|
| AI called from a Next.js route | Called only by the edge function |
| Free, 10 drafts a person and 30 a project each day | Organisation credits |
| `event_draft_runs` usage table | `ai.usage` |
| One form, then a finished draft | A conversation with a live preview |
| Claude Opus 5.6 by default | Model chosen by test and price |
| "Not a chatbot" in the research report | Chat, but the preview and option cards do most of the work |
| Files up to 4 MB, a Vercel limit | Files go to storage; the limit is set in stage 6 |

**Kept:** the whole Reuse a Past Event plan, the checklist and publish guard, checking facts against their source, building the draft in code, and the image-shrinking fix.

## 12. Not known yet

- Which Supabase plan the project is on. This decides 150 or 400 seconds a step.
- Whether an edge function keeps running when the browser disconnects. Supabase's pages don't say. Stage 3 tests it.
- Real cost, speed and accuracy. No real AI call has been made.
- How well each edit screen fits a small window. Some, such as the seat map, may need the full page.

## 13. Decisions

| Question | Answer |
|---|---|
| Included credits | Free 25 once, Basic 250, Plus 1,000, Pro 2,000 |
| More credits | Separate top-up, $10 per 1,000 |
| At zero | The assistant stops and offers a top-up. Nothing already made is lost |
| Price per credit | Twice our cost, to be checked against the 20-event test |
| Starting model | Haiku 5.5 unless the test says otherwise |
