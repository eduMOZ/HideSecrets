# Your own words and patterns

[← Back to the README](../README.md)

Nothing in a log says that a word is a customer's name or that a number is one of your tickets. These rules tell HideSecrets what only you know. The three boxes are under **Customize**, in the card **What gets masked**, at the level **Secrets and sensitive data**; the product settings share them with a team.

- [Words to always mask](#words-to-always-mask)
- [Patterns to always mask](#patterns-to-always-mask)
- [Words to never mask](#words-to-never-mask)
- [Product settings](#product-settings)

## Words to always mask

Nothing in a log says that `Orion` is a customer or `project-aurora` a code name, so the tool cannot guess them. List them in the box **Words to always mask** (under **Customize**, at the level with sensitive data) and every occurrence is masked as `[CUSTOMER_n]`.

- One entry per line, or separated by commas or semicolons. Case does not matter, and an entry can be several words (`Beispielbetrieb Nord`).
- An entry matches whole words only: `Orion` is masked in `Orion-staging-48213` and in `orion.log`, not inside `Orionis`. Entries shorter than two characters are ignored, and the first 200 are used.
- The list applies at the level **Secrets and sensitive data** (see [Choosing what to mask](usage.md#choosing-what-to-mask)), and it is not affected by the people categories; only unchecking **Customer domain and listed terms** (group Network and devices) turns it off. It wins over a detection of the same length, so a listed name is not relabeled as something else.
- It is remembered in this browser only (local storage), never sent anywhere. To share a list with a team or a customer, put it in `terms` of [`config.local.js`](#product-settings) instead.
- It is the way to hide company and customer names in any language: they carry no label, so nothing else finds them.

## Patterns to always mask

A ticket, contract or account number of your own (`CUST-482913`, `TCK-2041-A`) changes every time, so it cannot be listed as a word, and nothing else knows its form. Describe the form in the box **Patterns to always mask** (under **Customize**, at the level with sensitive data) and every value of that form is masked as `[CUSTOM_n]`.

- **One pattern per line, in a simple form:** `#` is one digit and `*` one or more characters up to a space, a quote, a comma, a semicolon or a bracket; everything else is matched as written, in any case. `CUST-######` finds `CUST-482913` and `cust-123456`, not `CUST-4829131` nor `XCUST-482913`: a pattern never matches a piece of a longer word or number.
- **Or a regular expression between slashes**, for those who know them: `/REQ-\d{6}/`, `/ref-[a-f0-9]{8}/i` (`i` is the only flag allowed). One written for a whole value, `/^…$/`, is looked for inside the text.
- **At the level Secrets and sensitive data only**, like your words to always mask; at **Secrets only** the patterns are not used. Among the sensitive data a pattern ranks like a secret: you asked for it by name, so a sensitive value overlapping it gives way, and **Words to never mask** does not apply to it. A longer secret around it wins (`password=CUST-482913.Zx9!q` is one secret).
- **Refused, with the reason under the box:** a pattern that can match an empty text, that is not valid, or that also matches an ordinary log (dates, times, ports, process numbers, sizes, versions, plain words): `#####` would mask every port and process number, `########` every date written `20261208`. Add the text around the number (`CUST-######`). A regular expression is also tried first in a worker on long runs of letters, digits and signs: one that takes too long there (such as `/(a+)+$/`) could freeze the page on a large log, so it is not used.
- Under the box, each pattern shows whether it is used and, once files are open, how many values it found. The first 50 patterns are used.
- It is remembered in this browser only (local storage). To share patterns with a team, put them in `patterns` of the [product settings](#product-settings): they are listed under the box too, marked "(product settings)".

## Words to never mask

The mirror of **Words to always mask**: a public domain or a name that identifies nobody, which you want to keep readable in every file without unchecking it each time. Type it in the box **Words to never mask** (under **Customize**; same format as the other list), or click **Never mask** on a row of the list (the button shows when you point at the row).

- **The whole value must match**, in any case: `docs.example.org` keeps `docs.example.org` readable, not `jane@docs.example.org` and not `example.org`. A domain also covers its subdomains: `example.org` keeps `docs.example.org` and `files.example.org` readable. `*.example.org` and `.example.org` mean `example.org`.
- **It never applies to secrets.** A password, a token or a key stays masked even if you list it. It only applies to sensitive data (names, e-mail addresses, logins, IPs, domains, devices…), so it needs the level **Secrets and sensitive data**.
- **A word that is also in Words to always mask** (or in the `terms` of the [product settings](#product-settings)) stays masked.
- **Nothing disappears from the list.** A value kept readable stays listed on the right, unchecked, with a note that names the entry that keeps it and a **Remove from list** button to mask it again. While the list is not empty, a red "Not masked: words you listed to never mask" reminder stays on screen, like for a category you turned off.
- Adding or removing a word replaces what you decided by hand on its values in the files already open.
- It is remembered in this browser only (local storage). To share a list of public domains with a team, put it in `publicDomains` of the product settings.

## Product settings

They are optional: HideSecrets works without any settings. To make it recognize the product you install (its host names, its own public domains, the generic account names its installer uses), copy `config.example.js` to `config.local.js` next to `index.html` and put your own values in it. The page loads it if it exists. `config.local.js` is ignored by git, so it never ends up in a public repository. The settings can also list **internal domain endings** that are not on the usual list (`extraTlds`: `.corp`, `.intranet`…) and **words to mask wherever they appear** (`terms`: a project, customer or site name that shows up in comments and free text, which nothing else can guess), and **patterns to always mask** (`patterns`: the product's own identifiers, as described in [Patterns to always mask](#patterns-to-always-mask)). The same words can also be typed in the page, in the box **Words to always mask** under the categories (one per line or separated by commas, any case, remembered in this browser). The words are masked together with the customer domain and share its checkbox. The test data and `tests/verify.js` use `config.example.js`, which describes an invented product.

The online copy at <https://edumoz.github.io/HideSecrets/> has no product settings: use a local copy (see [Getting started](usage.md#getting-started)).
