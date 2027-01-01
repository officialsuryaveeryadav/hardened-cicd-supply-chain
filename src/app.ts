import express, { type NextFunction, type Request, type Response } from "express";

// A deliberately small API. Its job in this repo is to give the pipeline a real
// artifact (with real third-party dependencies) to build, test, scan, SBOM,
// sign and attest. It is not meant to be a feature-rich service.

export interface Note {
  id: number;
  text: string;
}

const MAX_NOTE_LENGTH = 280;
const NAME_PATTERN = /^[\p{L}\p{N} .'-]{1,64}$/u;

export function createApp() {
  const app = express();
  const notes: Note[] = [];

  app.disable("x-powered-by");
  app.use(express.json({ limit: "4kb" }));

  // Baseline security headers for a JSON-only API.
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.set({
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    });
    next();
  });

  app.get("/healthz", (_req: Request, res: Response) => {
    res.json({ status: "ok" });
  });

  // Input is validated against an allow-list pattern and only ever returned as JSON.
  app.get("/api/greet", (req: Request, res: Response) => {
    const name = req.query["name"];
    if (typeof name !== "string" || !NAME_PATTERN.test(name)) {
      res.status(400).json({ error: "name must be 1-64 letters, digits, spaces, . ' or -" });
      return;
    }
    res.json({ message: `Hello, ${name}` });
  });

  app.get("/api/notes", (_req: Request, res: Response) => {
    res.json({ notes });
  });

  app.post("/api/notes", (req: Request, res: Response) => {
    const text: unknown = req.body?.text;
    if (typeof text !== "string" || text.trim().length === 0 || text.length > MAX_NOTE_LENGTH) {
      res.status(400).json({ error: `text must be a non-empty string of at most ${MAX_NOTE_LENGTH} characters` });
      return;
    }
    const note: Note = { id: notes.length + 1, text: text.trim() };
    notes.push(note);
    res.status(201).json(note);
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "not found" });
  });

  // Never leak stack traces to clients.
  app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
    res.status(status).json({ error: status === 500 ? "internal error" : "bad request" });
  });

  return app;
}
