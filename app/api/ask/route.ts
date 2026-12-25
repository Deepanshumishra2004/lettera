import { body, handle } from "../../../lib/api.ts";
import { answer } from "../../../lib/letter.ts";

export const maxDuration = 120;

export const POST = (req: Request) =>
  handle(req, async () => {
    const b = await body(req, { letter: 30_000, question: 1000 });
    return Response.json(await answer(b.letter, b.question, b.lang));
  });
