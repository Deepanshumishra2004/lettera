# Lettera

**That paper you keep ignoring? Lettera finishes it.**

Take a photo of a confusing letter, bill or notice. Lettera explains it aloud in simple Hindi or English, answers questions, writes the reply and puts the last date in your calendar. Built for the Stop Procrastinating track of the Sarvam Year-End Hackathon.

## Run it

You need Node 24 or later, a Sarvam API key and a [Neon](https://neon.com) Postgres database.

1. `npm install`
2. Copy `.env.example` to `.env` and fill in `SARVAM_API_KEY` and `DATABASE_URL` (the pooled connection string).
3. `npm run setup-db`
4. `npm run dev`, then open http://localhost:3000

Phone browsers allow the microphone only on https or localhost.

## Sarvam products used

| Product | Job |
|---|---|
| Document AI | Reads the photo |
| Sarvam 105B | Explains, answers and drafts |
| Saaras | Hears spoken questions |
| Bulbul | Reads the explanation aloud |

## How it stays honest

- Points and steps show the line in the paper they came from. The model only gives a line number; code fetches the real words, so a quote cannot be miscopied.
- Code compares numbers and email addresses in what the model writes with the paper. If one does not match, that text is redone or left out.
- Code, not the model, works out dates such as "within 30 days". The user checks the date before saving it.
- Lettera never sends anything. The user approves the reply, then copies or shares it.
- There is no login. Each browser gets a random secret cookie, and its papers are saved in a Neon Postgres database under a hash of that secret. Clearing cookies loses access. Photos are not saved there. Photos and questions go to Sarvam.

Lettera can make mistakes and does not replace a lawyer or other expert.

## Tests

- `npm test` checks quotes, dates, amounts and the calendar file.
- `npm run test:letters` sends the sample letters to Sarvam and compares the result with known answers. It uses credits.
- `npm run test:letters -- insurance path/to/photo.jpg` does the same with your own photo of a sample letter.
- `npm run fake-sarvam` starts an offline stand-in on port 4010. Set `SARVAM_BASE_URL=http://127.0.0.1:4010` to use it.

The sample letters are made up. `test/letters/make.py` draws them.

## What's next

Family sharing, form filling, more Indian languages and follow-up until the matter is closed.
