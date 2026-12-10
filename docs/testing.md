# Tests and test data

[← Back to the README](../README.md)

- [Test data](#test-data)
- [Checking the engine](#checking-the-engine)
- [Screenshots, end to end](#screenshots-end-to-end)

## Test data

The [`examples/demo/`](../examples/demo/) folder is a demo kit you can drop on the page (text files of many formats, a network capture and screenshots, see its [README](../examples/demo/README.md)). The files of [`examples/cases/`](../examples/cases/) are smaller, one subject each, and are what the tests check (see the [`examples/` README](../examples/README.md)). **Every value is invented**:

| File | What it shows |
|---|---|
| [`install-answers.conf`](../examples/cases/install-answers.conf) | An installer answers file: OIDC secret, registry and database passwords, keys, connection URLs with passwords, customer domain |
| [`install-console.txt`](../examples/cases/install-console.txt) | Console output from a failing install: PostgreSQL URL with a password, `Proxy-Authorization` header, public IP, email address in a log |
| [`german.txt`](../examples/cases/german.txt) | The same kinds of data in German: a support mail with titles, closing formula, tax and insurance numbers, phone formats, one-time codes, and look-alikes that stay visible |
| [`customer-email.txt`](../examples/cases/customer-email.txt) | An email from a customer describing their problem and pasting a secret and passwords along the way (including one written in French) |
| [`directory-and-cloud.txt`](../examples/cases/directory-and-cloud.txt) | LDAP/Active Directory entries (DN, `uid=`, SID, `sAMAccountName`), labeled cloud accounts (tenant, subscription, account, project, ARN), one-time codes, recovery codes, reset links, `git@host:path`; `client_id`, `uidNumber` and `default` stay visible |
| [`browsing.har`](../examples/cases/browsing.har) | A browser network export: credentials sent at sign-in, session cookie, access token, customer domain |
| [`firefox-profile.json`](../examples/cases/firefox-profile.json) | A Firefox profile recorded with logging on: the log lines kept as markers hold `Authorization` and `Proxy-Authorization` headers, session cookies, an OAuth code, a token in a WebSocket link, headers as Firefox logs them (`header="authorization" value="…"`), the Hawk header and the account number of Firefox Sync; its tables (runs of `null`, times as decimals) stay as they are, and the clean copy is still valid JSON |
| [`kubernetes.yaml`](../examples/cases/kubernetes.yaml) | A kubeconfig (key data, token) and a Kubernetes `Secret`; a `ConfigMap` and a public certificate stay readable |
| [`commands.sh`](../examples/cases/commands.sh) | Commands from a shell history: `curl -u`, `--password`, `mysql -p`, `sshpass`, an API key header, an exported token |
| [`netrc.conf`](../examples/cases/netrc.conf) | A `.netrc` file, in its two layouts |
| [`users.csv`](../examples/cases/users.csv) | A CSV export: the password column, e-mail addresses, phone numbers |
| [`dump.sql`](../examples/cases/dump.sql) | A SQL dump: `IDENTIFIED BY`, `WITH PASSWORD`, password hashes and tokens in an `INSERT` |
| [`diagnostic-notes.txt`](../examples/cases/diagnostic-notes.txt) | Hard cases: a name with no capital letters, an address written with `[at]`, a birth date with the month in letters, a PIN, a security answer, a password split in two strings, JSON escapes, coordinates in degrees, a network share; and look-alikes that stay visible |
| [`proxy.pac`](../examples/cases/proxy.pac) | A proxy auto-config file: domains written as suffixes (`.example.test`, `*.corp.example.test`), an internal ending, a listed project name; a public service and a private address stay visible |
| [`chat-export.txt`](../examples/cases/chat-export.txt) | A chat and a contact card: names with particles found from chat headers and mail headers then masked everywhere, a phone number spelled out, an e-mail cut over two lines and encoded in a link, a door code, a security answer, a password on two lines, a passport and a booking number, an address under its label, a Windows account; and look-alikes that stay visible |
| [`app.env`](../examples/cases/app.env) | A settings file with `SECRET_KEY`, `JWT_SECRET_KEY`, `SECRET_KEY_BASE` and a session secret; `PRIMARY_KEY=id` and `SORT_KEY=created_at` stay readable |
| [`network-private.txt`](../examples/cases/network-private.txt) | Private, loopback, CGNAT and link-local addresses, IPv4 and IPv6, netmasks and a version number: visible by default, masked with the private IP option (checked in `tests/expected/` as the `.private.txt` result) |
| [`personal-data.txt`](../examples/cases/personal-data.txt) | Phone numbers, IBAN, cards, serial number, MAC, IPv6, GPS, paths with a user name, a license key, and values that must stay visible |

## Checking the engine

For each text example, demo folder included, [`tests/expected/`](../tests/expected/) holds the expected result at both levels. To check that the engine still produces them:

```bash
node tests/verify.js
```

The script reads the engine straight from `index.html` and reports the first difference. A JSON example (`.har`, `.json`, JSON Lines) must also stay valid JSON once cleaned, at each level. After an intentional change to the rules, `node tests/verify.js --update` regenerates the expected results. **Review them before committing**: they are the reference for what must be masked.

The same script also builds small archives in memory (zip, tar.gz, gz) and checks that the reader unpacks them, cleans their paths, reports encrypted entries and stops an oversized one.

It also runs two checks aimed at leaks rather than at the expected text:

- **Leak corpora** ([`tests/corpus/`](../tests/corpus/)): invented values in realistic phrasings, and look-alikes that must stay visible. Every character of every value must be masked:
  - as text, at the levels that must mask it, with LF and CRLF line endings;
  - as a synthetic screenshot, laid out as OCR words in a monospace and a proportional font, with the reading errors seen on real screenshots ([`tests/lib/mutate.js`](../tests/lib/mutate.js)).

  `node tests/verify.js --report` prints, for each kind of value, how it survives each reading error, the ones not yet enforced included.
- **OCR replays** ([`tests/replay/`](../tests/replay/)): what the OCR read on real screenshots, recorded by the end-to-end tests, masked again in Node. For the two chat screenshots with face photos, also the boxes the face detector found.
- **Face photos** (end of `verify.js`): the mask around a face, the junk dropped on an avatar, the detector's own code, and the real model run in Node on the two chat screenshots of [`tests/faces/`](../tests/faces/README.md) (public-domain portraits as avatars, invented messages): every face must be under a mask and nothing else masked as a face.

## Screenshots, end to end

In [`tests/e2e/`](../tests/e2e/README.md), invented screenshots are rendered in Chromium and Firefox, dropped on the page, read by its OCR, masked and downloaded. The download is then checked: every secret under a mask, every mask painted, nothing readable left, and the look-alikes visible. They run in CI on changes to the page or the OCR, and every night. To run them locally:

```bash
cd tests/e2e && npm ci && npx playwright install chromium firefox && npm test
```
