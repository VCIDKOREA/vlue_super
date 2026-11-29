import { Hono } from "hono";
import { requireUserHeader } from "../middleware/cardGate.js";
import { normalizeBizcardFields, parseBizcardWithGemini } from "../services/bizcard/bizcardStructuredParse.js";
import { scoreBizcardTrustDetail } from "../services/bizcard/bizcardTrustScore.js";

export const bizcardScanRoutes = new Hono();

bizcardScanRoutes.use("*", requireUserHeader);

bizcardScanRoutes.post("/scan", async (c) => {
  const body = await c
    .req
    .json()
    .catch(() => ({} as { text?: string; imageBase64?: string; mimeType?: string; fallbackCard?: Record<string, unknown> }));
  const text = String(body.text || "").trim();
  const imageBase64 = String(body.imageBase64 || "").trim();
  const fallbackCard = body.fallbackCard && typeof body.fallbackCard === "object" ? body.fallbackCard : null;
  if (!text && !imageBase64 && !fallbackCard) {
    return c.json({ error: "명함 텍스트 또는 이미지가 필요합니다." }, 400);
  }
  try {
    const parsed = await parseBizcardWithGemini({ text, imageBase64, mimeType: body.mimeType });
    const card = parsed?.fields || (fallbackCard ? normalizeBizcardFields(fallbackCard as any) : null);
    if (!card) return c.json({ ok: false, error: "gemini_unavailable" }, 503);
    const { trust, evidence } = await scoreBizcardTrustDetail(card);
    return c.json({
      ok: true,
      provider: parsed?.provider || "fallback",
      card,
      trust,
      evidence
    });
  } catch (err) {
    console.warn("[bizcard] scan failed", err);
    return c.json({ ok: false, error: "scan_failed" }, 502);
  }
});
