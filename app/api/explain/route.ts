import { body, handle } from "../../../lib/api.ts";
import { explain } from "../../../lib/munshi.ts";

export const maxDuration = 120;

export const POST = (req: Request) =>
  handle(req, async () => {
    const b = await body(req, { letter: 30_000 });
    return Response.json(await explain(b.letter, b.lang));
  });
