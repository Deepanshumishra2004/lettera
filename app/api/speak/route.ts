import { body, handle } from "../../../lib/api.ts";
import { speak } from "../../../lib/sarvam.ts";

export const POST = (req: Request) =>
  handle(req, async () => {
    const b = await body(req, { text: 2500 });
    return new Response(new Uint8Array(await speak(b.text, b.lang)), { headers: { "content-type": "audio/mpeg" } });
  });
