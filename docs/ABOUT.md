# About: which build is running

The account menu (the avatar at the right of the header) has an **About** item. It names the application and,
under it, the release the server reports. Choosing it opens a dialog with the details. It answers one question
for a user, a tester or support: which build is this environment running?

```
 Account menu                      About dialog
┌──────────────────────────────┐  ┌────────────────────────────────────────────┐
│ Alice Example                │  │ About Acme Orders                       ✕  │
│ alice@example.com            │  ├────────────────────────────────────────────┤
├──────────────────────────────┤  │ Environment     dev                        │
│ ⚙  Preferences               │  │ Release         0.2.0-SNAPSHOT.1a2b3c4     │
│ ☾  Dark mode            ( ○) │  │ Build           1a2b3c4  [Copy]            │
│ ⓘ  About Acme Orders         │  │ Built           2026-11-10 22:50 UTC       │
│    0.2.0-SNAPSHOT.1a2b3c4    │  │ Server started  2026-11-10 23:04 UTC       │
├──────────────────────────────┤  │ Next UI         1.0.0-RC.39                │
│ ⎋  Sign out                  │  │ QQQ             4.1.0-RC.29                │
└──────────────────────────────┘  │ UI API          1.8.0                      │
                                  ├────────────────────────────────────────────┤
                                  │                           [Copy details]   │
                                  └────────────────────────────────────────────┘
```

## Where the facts come from

| Row | Source | Meaning |
|-----|--------|---------|
| Title | `metaData.branding.appName` | The application's name; `About this application` without one. |
| Environment | `metaData.environmentValues.APP_ENVIRONMENT` | The deployment's name, for example `dev`, `staging`, `prod`. |
| Release | `metaData.environmentValues.APP_VERSION` | The application's release as deployed: `0.1.3`, `0.1.2-RC.3`, `0.2.0-SNAPSHOT.1a2b3c4`. |
| Build | `metaData.environmentValues.APP_COMMIT` | The commit the running image was built from. The first seven characters are shown; **Copy** copies the whole id. |
| Built | `metaData.environmentValues.APP_BUILT_AT` | When the running image was built. This is not the date the release was tagged or deployed. |
| Server started | `metaData.environmentValues.APP_STARTED_AT` | When the server process that answered the metadata request started. With several nodes, it is that node's start. |
| Next UI | `NEXT_PUBLIC_APP_VERSION` (this build) | This frontend's version. |
| QQQ | `metaData.environmentValues.QQQ_VERSION` | The QQQ version the application runs on. |
| UI API | `GET /qqq/v1/version` (`apiVersion`) | The UI API version the server implements. |

Both dates are shown to the minute in UTC (`2026-11-10 22:50 UTC`), the same for every viewer, so two people
comparing a build read the same text. **Copy details** copies the application's name and every row as
`Label: value` lines, with the full commit id, for a support ticket.

## What the application does

Nothing in the frontend is specific to one application. `metaData.environmentValues` is the map QQQ already
publishes to signed-in users (analytics and Google Picker settings); an application adds a build fact by setting
`QQQ_ENV_<NAME>` in its environment (for example `QQQ_ENV_APP_VERSION=0.1.3` in its image), or by putting the
name into its instance's environment values in code. The server sends only the names on its allow-list, so the
six names above must be on it: that needs a QQQ release that publishes them. Until then, and against any older
server, the values are absent.

The values reach signed-in users only; the metadata request needs a session. Nothing here is shown before sign-in.

## When a fact is not known

- A row whose value is absent is left out. Nothing reads `unknown` and nothing is shown as an error.
- A value that does not have the expected shape is treated as absent: a release or version is at most 64
  characters of letters, digits, `.`, `_`, `+` and `-`; a commit is 7 to 40 lower-case hex digits; a date is an
  ISO-8601 instant with a zone; an environment is at most 32 characters of letters, digits, space, `.`, `_`
  and `-`. The literal `unknown` is treated as absent.
- When the server reports neither a release, a commit nor a build time, the dialog says
  `This server does not report its release.` and still lists the Next UI and UI API versions.
- A server without `GET /version`, or one that fails to answer it, shows no UI API row.

## Keyboard and screen readers

About is a `menuitem` like the others in the account menu: arrow keys, Home and End reach it, Enter or Space
opens it. The menu closes, focus returns to the account button, and the dialog opens from there. The dialog is
a modal `dialog` named `About <application>`; focus is trapped in it; Escape, the close button (`Close about`)
or a click outside closes it, and focus returns to the account button. The facts are a description list
(`dt`/`dd`), the dates are `<time>` elements with the full instant, and each copy button's name changes to
`…: copied` for two seconds after a copy. It uses the theme's tokens, so it follows light and dark mode.

CSS hooks: `menu-item-about`, `menu-item-about-release`, `about-dialog`, `about-overlay`, `about-facts`,
`about-<row>` (`environment`, `release`, `build`, `builtAt`, `startedAt`, `frontend`, `qqq`, `uiApi`),
`about-no-build-facts`, `button-about-copy-build`, `button-about-copy-details`, `button-about-close`.
