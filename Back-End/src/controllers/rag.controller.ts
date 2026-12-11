import type { Request, Response } from "express";

/**
 * POST /api/rag/query
 *
 * Stub: returns a fixed reply so the dashboard -> backend wiring is proven
 * before retrieval or the model is involved. Nothing is read or stored.
 */
export const ragQuery = async (req: Request, res: Response) => {
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (!question) {
    return res.status(400).json({ success: false, message: "question is required" });
  }

  return res.json({
    success: true,
    data: {
      answer: "SmartFlow RAG endpoint is online and received your question.",
      question,
      sources: [],
    },
  });
};
