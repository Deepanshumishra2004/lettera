import { handle } from "../../../lib/api.ts";
import { listPapers, owner } from "../../../lib/db.ts";

export const GET = (req: Request) =>
  handle(req, async () => {
    const who = await owner(true);
    return Response.json({ papers: await listPapers(who!) }, { headers: { "cache-control": "no-store" } });
  }, false);
