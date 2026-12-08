# What gets masked

[← Back to the README](../README.md)

- [Every kind of value](#every-kind-of-value)
- [The customer domain and other domains](#the-customer-domain-and-other-domains)
- [What stays visible](#what-stays-visible)

How to choose the level and turn a category off: [Choosing what to mask](usage.md#choosing-what-to-mask). What is specific to images (tables, face photos): [Screenshots](screenshots.md). The words each language adds: [Languages](languages.md).

## Every kind of value

| Level | What is masked | Placeholder |
|---|---|---|
| **Secrets only** | Passwords (including the French "mot de passe: …"), tokens, OAuth/OIDC client secrets, `Authorization` headers, session cookies, JWTs, PEM private keys, well-known API keys (AWS, GitHub, Slack, Google…), variables named `*_SECRET`, `*_PASSWORD`, `*_TOKEN`, named keys (`*_BASE_KEY`, `*_COOKIE_KEY`, `kek`…), passwords embedded in a URL (`postgres://user:PASSWORD@host`). Also: every value of a Kubernetes `Secret`, private key data in a kubeconfig, `.netrc` passwords, passwords on a command line (`curl -u user:PASSWORD`, `--password`, `mysql -pPASSWORD`, `sshpass -p`), SQL (`IDENTIFIED BY '…'`, the sensitive columns of an `INSERT`), the `password` column of a CSV, password hashes (bcrypt, argon2, crypt), license keys, PGP private keys, PIN codes, the answer to a security question (`Die Antwort auf die Sicherheitsfrage ist »…«`), a password written as several strings (`"Demo" + "Only"`) or given in two pieces in a sentence (`verwenden Sie zunächst Herbstlaub! und hängen 6047 an`), a door or Wi-Fi code given in a sentence (`le code pour entrer demain est 7391#`), one-time codes (`Your verification code is 482913`, `OTP: 771204`), tokens in the path of a reset, invite, verification or share link (`https://host/s/<token>`, also with escaped slashes in JSON), tracking cookies (`_ga`, `_gid`…), a password on the line(s) under `Mot de passe :`, long tokens in a link (`?code=…`, `state=`, `invite=` when they mix letters and digits). A value with JSON escapes (`\u0021`) is masked whole, and JSON written with `\u…` escapes (`api\u005fkey`, `name\u0040example\u002eorg`) is read decoded. Also: passwords and passphrases with spaces between quotes (French « », German »…« and „…“ too: `Die Entsperrphrase lautet »Sieben grüne Blätter!«`), the `"value"` of a secret event, Terraform outputs marked `"sensitive": true`, secrets in a YAML block, recovery and backup codes (`Ersatzcodes`, `Notfallcodes`…), and base64 bodies of a HAR that hide a secret. On images, also long random strings with no name in front. **A secret found once is masked wherever it comes back in the same text** (a password typed twice, a code repeated in the body of a mail). | `[SECRET_n]` |
| **Secrets and sensitive data** | All of the above, plus email addresses, also when written to dodge robots (`name [at] example [dot] org`), cut by the end of a line, or encoded in a link (`name%40example.com`) | `[EMAIL_n]` |
| | person names, with the user ID shown next to them (`Jane DOE`, `JANE DOE 1234567`, `Author: Jane Doe`, a chat header (`Jane Doe 09:41` alone on a line, or `Elise 10:12 AM` with a known first name), a Slack handle before a time (`pmartin 4:01 PM`, `jcarter 1 hour ago`: masked wherever it is written, a bot such as `deploy-bot` excepted), `From:` / `To:` / `À :` headers, a name before an address in angle brackets (`Jane Doe <jane@example.org>`), the fields `operator`, `manager` and `requested by`, a first or last name given by its field (`"vorname":"Franziska"`, `nachname: Österreich`), the name after `c/o`, the name behind a `jane.doe@` address (masked wherever it is written, even without its accents), `my name is …`, particles such as `d'Aubigné`; once a name is found, its words are masked everywhere in the same file, even alone, `Jane's screen` in a video call; a name inside a file name, when it is found in the file or starts with a known first name (`Personalbogen_Jörg_Weiß_1986-03-23.pdf`: the whole name of the file, extension aside); the value of `Alias:` or `Nickname:` in any script) | `[PERSON_n]` |
| | logins shown as `account@machine` in shell prompts and terminal tabs, and Windows accounts (`ATELIER\jdoe`) (`jdoe@WS-0042`, `localadmin@WS-0042`); only a generic account on a generic machine (`admin@ubuntu-server`) stays visible. A login given by its label (`Benutzername lautet j.weiss`, `username: j.doe42`, `?user=j.weiss`) is masked when it has a dot or a digit, as a person's does (also an account named in a sentence: `Sein Konto lautet r.weissgaerber`); once found, a login is masked wherever it comes back (`ATELIER\jdoe`, then `"benutzer":"jdoe"`); a login in quotes after its label is masked when it is made of letters only (`"benutzer":"foesterreich"`); service accounts (`svc_deploy`, `terraform-runner`) and plain words (`username: required`) stay visible | `[LOGIN_n]` |
| | public IP addresses, IPv4 and IPv6 (loopback, link-local and private addresses stay visible) | `[PUBLIC_IP_n]` |
| | private IP addresses (`10.x`, `172.16–31.x`, `192.168.x`, `100.64.x`, `169.254.x`, IPv6 `fe80::` and `fd…`), **only if you tick the optional "Private IP addresses" box** (off by default); loopback, `0.0.0.0`, netmasks and multicast are never masked | `[PRIVATE_IP_n]` |
| | phone numbers, also spelled out (`zéro six, douze, trente-quatre…`, `null null eins fünf eins…`): international (`+44 7700 900123`), French (`01 99 00 12 34`, `0612345678`), German (`0171 1234567`, `(089) 123456`), North American (`(555) 010-0199`, `+1 (202) 555-0138`) | `[PHONE_n]` |
| | IBANs (checksum verified), bank card numbers (known card prefix and Luhn checksum), and the security code and expiry date of a card when a label names them (`card_cvv=…`, `expiry: 12/30`) | `[BANK_n]` |
| | devices and locations: MAC addresses, labeled serial numbers (`Serial number: …`, `Seriennr.: …`, `device_serial=…`, `S/N`, `service tag`, IMEI), devices named by a label (`Gerätename: NB-MUELLER-0815`, `Rechner: NB-RW-019`, `Das Gerät heißt …`, `computer name: …`), a machine name holding a person's name found in the file (`BER-LT-JWEISS-07`), GPS coordinates, decimal or degrees-minutes-seconds | `[DEVICE_n]` |
| | birth dates (also written out in a sentence with `geboren`: `am neunten Oktober neunzehnhundertvierundachtzig geboren`; the same date written another way elsewhere in the text is masked too, `4. Mai 1979` then `1979-05-04` in a file name), postal addresses (also under a label standing alone on its line, as in a contact card, or ending a sentence (`… an meine Privatanschrift:`), with the recipient's lines before the street), identity documents, employee numbers, tickets and booking references, cloud account, tenant, subscription and project ids (also the account inside an ARN), only when a label names them (`Passeport : 00AA00000`, `dossier Q7X9LM`, `birth_date=…`, `date of birth: …`, `Naissance : 07 décembre 1988`, `born on March 3rd, 1990`, `address="42 rue …"`; `ip_address`, `email address` and the like are left alone) | `[PERSONAL_n]` |
| | the user name in a path: `/Users/jdoe/…`, `/home/jdoe/…`, `C:\Users\jdoe\…`, `\\server\homes\jdoe\…` (`root`, `runner`, `Shared`… stay visible) | `[USERNAME_n]` |
| | the customer part of a product's host names, once described in the [product settings](custom-rules.md#product-settings) (`<service>.<vendor>.<customer>.<tld>`) | `[CUSTOMER_n]` |
| | any other domain that is not a well-known public service (identity provider, intranet…), as a whole host name | `[DOMAIN_n]` |

Your own words and patterns are masked as `[CUSTOMER_n]` and `[CUSTOM_n]`: see [Your own words and patterns](custom-rules.md).

**A given value always gets the same placeholder, and different values get different ones**, so you can still follow relationships in a cleaned file.

## The customer domain and other domains

**The customer domain** is listed with the network items, with one checkbox for all its occurrences. Once known, it is masked wherever it appears (`NO_PROXY=<vendor>.<customer>`, `sso.<customer>`…) and in every other file of the session.

**Other domains** come right after it, masked by default: any domain that is not a well-known public service (GitHub, Docker, Google, Microsoft, Let's Encrypt…) may belong to the customer, whatever their sector. Uncheck the ones that identify nobody.

## What stays visible

- Private, local and reserved IP addresses (`10.x`, `172.16–31.x`, `192.168.x`, `127.x`…), unless you tick the optional "Private IP addresses" box
- Ports, paths, versions, error messages, HTTP status codes
- Host names without a public domain (`srv-payment-01`, `postgres.fx.svc.cluster.local`) and well-known third-party domains (image registry, GitHub, Docker…)
- Identifiers that are not secret: `client_id`, service account names, UUIDs (`crontab_id=…`), Kubernetes pod names, container image names (`owner/image`), commit hashes
- Paths to key files (`private_key: /app/secrets/hub-private-key`): the path is not the key
- Values that look like code or an ordinary word (`theme=dark`, `${VARIABLE}`, `true`)
- What you list in [Words to never mask](custom-rules.md#words-to-never-mask) (sensitive data only, never a secret)
