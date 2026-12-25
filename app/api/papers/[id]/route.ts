import { BadRequest, handle } from "../../../../lib/api.ts";
import { deletePaper, owner, savePaper } from "../../../../lib/db.ts";

type Context = { params: Promise<{ id: string }> };

async function paperId({ params }: Context) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new BadRequest("id");
  return id;
}

export const PUT = (req: Request, ctx: Context) =>
  handle(req, async () => {
    const id = await paperId(ctx);
    const text = await req.text();
    if (text.length > 200_000) throw new BadRequest("size");
    let paper: any;
    try { paper = JSON.parse(text); } catch { throw new BadRequest("json"); }
    if (paper?.id !== id || typeof paper.letter !== "string" || typeof paper.about?.title !== "string" || text.includes("\\u0000")) throw new BadRequest("paper");
    await savePaper((await owner(true))!, id, paper);
    return new Response(null, { status: 204 });
  }, false);

export const DELETE = (req: Request, ctx: Context) =>
  handle(req, async () => {
    const id = await paperId(ctx);
    const who = await owner(false);
    if (who) await deletePaper(who, id);
    return new Response(null, { status: 204 });
  }, false);
