import { BadRequest, handle } from "../../../../lib/api.ts";
import { readingResult } from "../../../../lib/sarvam.ts";

export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  handle(req, async () => {
    const { id } = await params;
    if (!/^[\w-]{1,100}$/.test(id)) throw new BadRequest("id");
    return Response.json({ text: await readingResult(id) });
  }, false);
