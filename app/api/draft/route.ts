import { body, handle } from "../../../lib/api.ts";
import { draft } from "../../../lib/letter.ts";

export const maxDuration = 120;

export const POST = (req: Request) =>
  handle(req, async () => {
    const b = await body(req, { letter: 30_000 }, { reason: 1000, refused: 3 });
    return Response.json(await draft(b.letter, b.reason.trim(), b.refused === "yes", b.lang));
  });
