# Punjab Board – set-up (second Google Drive + second Apps Script)

The website now has two boards that share ONE Firebase project, told apart by a `board` field on every material:

| Board | Website prefix | `board` value | Apps Script file |
|---|---|---|---|
| Federal Board (FBISE) | `/fbise/...` | `federal` (or no field = old items) | `AutoPublisher.gs` – **unchanged** |
| Punjab Board (BISE Punjab) | `/punjab/...` | `punjab` | `AutoPublisher-Punjab.gs` – new |

Old Federal items have no `board` field. The website treats "no field" as Federal, so **nothing has to be migrated**.

## 1. Set up the Punjab script (about 10 minutes)
1. Sign in to the Google account whose Drive will hold the Punjab PDFs.
2. Go to script.google.com -> **New project** -> name it "StudyLeem Auto-Publisher Punjab".
3. Paste the whole of `AutoPublisher-Punjab.gs` into `Code.gs`. (Do not paste `Blog.gs`; the blog is shared by both boards and keeps running from the Federal account.)
4. Project Settings -> Script Properties. Add the same three properties as the Federal script:
   * `GEMINI_API_KEY` – your Gemini key (the same key works)
   * `SERVICE_ACCOUNT_JSON` – the SAME Firebase service-account JSON you already use (both boards write into the same Firebase project)
   * `NOTIFY_EMAIL` – the e-mail that should receive the Punjab report (optional; default = the Google account)
5. Run `setup()` once (creates the Drive folder **StudyLeem Uploads - Punjab** with Done / Needs attention / Duplicates), then `testConnections()`, then `createTrigger()`.
6. Drop Punjab PDFs into **StudyLeem Uploads - Punjab**. File names work exactly like the Federal ones, e.g. `Class-9-Physics-Chapter-1.pdf`, `Class-10-Chemistry-Ch3-Notes.pdf`, `Physics Chapter 1 - 9th Class.pdf`. Class 5 to 12 are accepted, the chapter title is optional, and the folder name can supply a missing class or subject.

The e-mail report of this script says **[Punjab Board]** in the subject and lists the board and the website link at the top, so you can tell the two reports apart.

## 2. One small change in the Federal script (recommended)
The Federal script checks for duplicates by class + subject + chapter. Once Punjab items exist, a Punjab "Class 9 Physics Chapter 1" would look like a duplicate of the Federal one and the Federal PDF would be moved to *Duplicates*. To prevent that, make the duplicate check ignore Punjab items. In `AutoPublisher.gs`, function `findExisting_`, find:

```js
    const fl = row.document.fields || {}, id = row.document.name.split('/').pop();
```

and add ONE line right after it:

```js
    if (fl.board && fl.board.stringValue && fl.board.stringValue !== 'federal') continue;   // ignore other boards' items
```

Nothing else in the Federal script changes, and it keeps saving Federal items without a `board` field, which the website reads as Federal.

(If you prefer, you can also make the Federal script write `board: 'federal'`, but it is not needed.)

## 3. Uploading by hand (admin panel)
The Upload form now starts with a **Board** selector. The Manage page has a board filter and a board column, and a PDF can be moved to the other board with Edit -> Board.

## 4. Adding another board later (e.g. Oxford)
1. `boards.js`: add one entry to `BOARDS` (name, URL prefix, colour, class stage names).
2. `vercel.json`: copy the `/punjab` rewrite and redirect blocks with the new prefix.
3. `api/page.js`: add the board to `BOARD_TEXT` / `boardize`, and `firebase-client.js` accepts it automatically.
4. Copy `AutoPublisher-Punjab.gs`, change the `BOARD*` values in `CFG`, and use it with that board's Drive.
