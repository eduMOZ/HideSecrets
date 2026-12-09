# Languages

[← Back to the README](../README.md)

- [What each language covers](#what-each-language-covers)
- [Reading screenshots](#reading-screenshots)
- [Adding a language](#adding-a-language)
- [Limits of the multilingual design](#limits-of-the-multilingual-design)

## What each language covers

HideSecrets reads **English, French and German**, all at once: a file that mixes them (a German mail quoting an English log) is read in each language, whatever language the page itself speaks (the interface is in English, French or German too: see [Language of the page](usage.md#language-of-the-page)). What depends on a language is the words that label a value (`password`, `mot de passe`, `Passwort`), the titles and greetings before a name (`Mr`, `Madame`, `Herr`), the closing formulas before a signature (`Best regards`, `Cordialement`, `Mit freundlichen Grüßen`), the names of identity documents and numbers written in groups (`Steuer-ID`, `Sozialversicherungsnummer`), month names in dates, the first names, and the national phone formats. Everything else (IP addresses, IBAN, cards, tokens, domains, MAC addresses) is the same in every language.

| | English | French | German |
|---|---|---|---|
| Secrets, one-time and recovery codes, door and Wi-Fi codes | yes | yes | yes |
| Birth date, address, identity documents, labeled numbers | yes | yes | yes |
| Names after a label, a title, a greeting or a closing | yes | yes | yes |
| Phone numbers in national format | North American | French | German |
| Screenshots (OCR) | yes | yes | yes |
| How much it has been tested | most of the examples and screenshots | most of the examples and screenshots | a fixture ([`german.txt`](../examples/cases/german.txt)), a leak corpus of about 470 phrasings checked as text and as synthetic screenshots with OCR reading errors ([`tests/corpus/de.js`](../tests/corpus/de.js)), and eleven screenshots masked in real browsers ([`tests/e2e`](../tests/e2e/README.md)) |

"Yes" means the rule exists, not that the three languages have the same depth. English and French have been exercised the longest, on the whole example set. German has the deepest automated tests for screenshots, but it is newer in real use: expect more misses and more look-alikes taken for values, and report them.

## Reading screenshots

The OCR engine ships with the language data of the three languages (`ocr/*.traineddata.gz`, about 4.5 MB in all) and loads them together. With German added, `ß`, `ä`, `ö` and `ü` are read correctly (without it, `Grüßen` came out as `GrüBen`), and English and French are read exactly as before, at the same speed. To read fewer languages, or others, list them in `config.local.js`: `ocrLanguages: ['eng', 'fra']`.

## Adding a language

All the words live in one block, `LANGS`, at the top of the engine in `index.html`: one entry per language, each a list of short regular-expression fragments. Copy the `de` entry, translate the lists (the comment above it says what each one is for), add a few first names, and add a fixture such as [`examples/cases/german.txt`](../examples/cases/german.txt) with the values that must be masked and the look-alikes that must stay visible. `node tests/verify.js --update` writes the expected result, and you read it once to check it. No other code changes. For the screenshots, also drop the language's file from [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) (`xxx.traineddata`, gzipped) in `ocr/` and add its code to `ocrLanguages`. A language that writes with another alphabet (Greek, Cyrillic, Arabic, Chinese…) and its names are only found after a label, because the "capital letter" clue does not exist in those scripts.

A new language is ready to publish when: its fixture masks every value it lists and keeps the look-alikes visible (read the expected files once, line by line); a leak corpus `tests/corpus/<code>.js`, built like the German one, passes; the existing English, French and German fixtures are unchanged by `node tests/verify.js`; a screenshot in that language (invented data) has been read in the page with its OCR data loaded; the table above says how much it was tested.

## Limits of the multilingual design

- **All languages are always on.** There is no language choice for the detection (the language of the page does not change it): a word that is a label, a title or a first name in one language is also read as such in the others, so a word can be taken for a value in a language you did not expect. Uncheck the detection, or turn the category off.
- **The interface speaks English, French or German.** A fourth language of the interface is a new block of translations in `index.html` (see the comment above `UI_LANGS`); `node tests/i18n.js` lists every text still missing. It is independent of the languages the detection reads.
- **Without a clue, nothing is masked.** National identity numbers, postal addresses and birth dates are found only after a label in one of the three languages. Company and customer names stay visible in every language unless you list them in [Words to always mask](custom-rules.md#words-to-always-mask).
- **Names are found from a list of first names**, built mainly from English and French names, with about a hundred German ones added; an unusual first name needs a label, a title, a greeting or a closing before it.
- **Phone formats** are North American, French and German, plus the international form. Another national format is found only as an international number or after a label.
- **Screenshots**: a language whose data is not loaded in the OCR engine is read badly (accents and `ß` come out wrong, and the labels are then not recognized). Pages with columns are read less reliably than single-column pages, in any language.
- **Other languages and scripts** are not covered until someone adds them (see [Adding a language](#adding-a-language)). Another alphabet (Greek, Cyrillic, Arabic, Chinese…) only gets names after a label, because the "capital letter" clue does not exist there.
