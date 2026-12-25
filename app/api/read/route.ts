import { handle, upload } from "../../../lib/api.ts";
import { startReading } from "../../../lib/sarvam.ts";

export const POST = (req: Request) =>
  handle(req, async () => {
    const { file, form } = await upload(req, "photo", "image/", 4_000_000);
    const language = form.get("letterLanguage") === "hi-IN" ? "hi-IN" : "en-IN";
    const name = file.type === "image/png" ? "letter.png" : "letter.jpg";
    return Response.json({ id: await startReading(file, name, language) });
  });
