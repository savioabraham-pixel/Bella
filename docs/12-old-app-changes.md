# 12 — What the old app gained since August

The rewrite was planned against the `index.html` of 9 August 2026 (`a8009a2`). `main` has had 191
more commits since then, up to 4 December 2026 (`c6d0b59`). This page lists what they added and
suggests what the new app needs, and when.

| Old app | August | December |
|---|---|---|
| Functions in `index.html` | 209 | 961 |
| Backend addresses the page calls | 7 | about 100 |

The list comes from the commit messages and the page's code. Nothing was tried on the live site, so
a feature can be listed here and still wait for a backend release.

## Already covered

The new app has these by design:

- Conversations follow a person between devices, and a deleted one stays deleted.
- The older part of a long conversation is summarised instead of being sent again in full.
- Bella's instructions for one person contain nothing about another user.
- Pressing Send twice does not send the message twice.
- Dates of birth are stored as `YYYY-MM-DD`.

## Needed before people can switch

| # | What | In the new app today | Phase |
|---|---|---|---|
| 1 | Google and phone sign-in, "Not you?", and changing a phone number before or after losing it | Google, "Not you?" and a code by text message at sign-up are done, for Gmail addresses only. The old app also asks for a code at every later sign-in. That is missing, and so is changing a number | 2, 6 |
| 2 | Consent tick box, privacy notice, over-18 check | At sign-up, with a draft text that the owner still has to approve. People who are moved from the old app must be asked too | 2, 7 |
| 3 | Deleting an account, and downloading your data | Done. The sign-in record in Firebase stays | 7 |
| 4 | Moving existing accounts, conversations and memories out of the Google Sheet | Not started | 2, 4 |
| 5 | English by default, and Bengali, Hindi or Marathi when the person writes it or picks it with a button | The button is done, but not yet tried with the real model. Until somebody uses it, Bella answers in whatever language she is addressed in. The buttons and messages of the app itself are in English | 6 |
| 6 | The person's own time zone | Done | 6 |
| 7 | Looking things up on the web before answering, with sources | Missing | 5 |
| 8 | Memory: remember, show, correct and forget | Done, but not yet tried with the real model | 4 |
| 9 | Microphone, and spoken replies in all four languages | Missing | 5 |
| 10 | Reading attached PDF, Word, Excel and PowerPoint files and photos | Missing | 5 |
| 11 | My Profile with a photo, and a "match my device" theme | Done, except the photo, which needs file storage | 6 |
| 12 | Feedback that reaches somebody | Done: stored, then emailed to the owner. A server needs its mail settings first | 6 |
| 13 | Readable dark mode, and a layout that fits small and sideways phones | Done | 6 |

Before changing phone sign-in, read commits `584f387`, `c9dc7ae` and `f5f5ee6` on `main`. They
explain why the security check failed and told people their code was never requested.

## Can wait until after the switch

- **Acting for you:** reminders, tasks, a shopping list, plans with steps, and following up later.
  Bella shows a card to approve, edit or ignore before she changes anything, and asks once before
  she may use each kind of action.
- **Notifications** when Bella is closed, birthday wishes, and a weather watch.
- **Weather and places:** the top bar has the weather, with air quality and an hourly and weekly
  forecast, and the location. Still missing: official warnings of severe weather, radar, Fahrenheit,
  finding places, and Bella using the weather in her answers.
- **Files she makes:** Word, PDF, Excel and PowerPoint, and charts drawn from numbers in the chat.
- **Shopping answers** as cards with price, shop and link.
- **The Workshop's 49 tools:** translation, writing help, study, documents, PDF, data, charts, money,
  travel, meeting minutes, transcription, pictures, tasks and voice.
- **Larger screens of their own:** Interpreter, Image Studio, invoices and quotes with GST, and B-Meet
  for recording calls.
- **Fun:** GIFs, stickers, and about 600 animated emoji.
- **Admin:** members, costs, the audit log, consents and deletions.

## Do not copy

- The family texts written into the page, and recognising people by their name. Profiles belong in
  the database, and identity comes from the sign-in.
- Lists of words that guess what a message is about. They refused ordinary sentences such as one
  asking for a nearby hospital. Let the model choose a tool instead.
- Repairs for conversations kept in the browser. The new app keeps them on the server.
- Tiles for things that do not exist yet: Gmail, Drive, Calendar, Meet and Contacts, "Hey Bella",
  Holographic Bella and Smart Home.

## Rules worth keeping

- Never write down what someone says about their health unless they ask. The new app's memory follows
  this. Its summary prompt does the opposite: it keeps grief and worry on purpose, so that the next
  reply is not careless. Decide which it should be.
- Never confirm to one person that Bella knows something about another.
- Never repeat an old price or figure without checking it again.
- When something could not be checked, say so. "No memories" and "could not load them" are different
  answers.

## Decisions to make

1. **Which of these do people use?** Build those first. The old backend has saved usage figures since
   October, so start there; they were made for tracking cost and may not show every feature.
2. **Rebuild the tools, or call the old backend from the new API?** Calling it could save most of the
   work after the switch. Its code is not in this repository, so check first whether that is safe.
3. **Pause new features on `main`?** It gained 191 commits in four months, against 19 on `beta`, so
   the gap is growing.
