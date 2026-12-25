import { handle, upload } from "../../../lib/api.ts";
import { listen } from "../../../lib/sarvam.ts";

export const POST = (req: Request) =>
  handle(req, async () => {
    const { file } = await upload(req, "audio", "audio/", 4_000_000);
    return Response.json({ text: await listen(file) });
  });
