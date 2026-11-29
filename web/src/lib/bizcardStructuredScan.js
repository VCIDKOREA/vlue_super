import { apiUrl } from "./apiBase.js";
import { vlueAuthHeaders } from "./vlueAuthHeaders.js";
import { isPersonName, isTitlePhrase, parseBizcardFromText } from "./bizcardOcrParser.js";

export const EMPTY_BIZCARD = {
  name: "",
  company: "",
  department: "",
  position: "",
  mobile: "",
  tel: "",
  fax: "",
  email: "",
  address: "",
  website: ""
};

function collapseHangulName(value) {
  const s = text(value);
  if (/[가-힣]/.test(s) && !/[A-Za-z]/.test(s)) return s.replace(/\s/g, "");
  return s;
}

function text(value) {
  if (value == null) return "";
  const s = String(value).trim();
  return !s || s === "null" ? "" : s;
}

function digits(value) {
  return String(value || "").replace(/\D/g, "");
}

export function isMobileNumber(value) {
  return /^01[016789]/.test(digits(value));
}

export function cardFromParser(parsed) {
  const phone = text(parsed?.phone);
  const parsedMobile = text(parsed?.mobile);
  const parsedTel = text(parsed?.tel);
  const mobile = parsedMobile || (isMobileNumber(phone) ? phone : "");
  const tel = parsedTel || (phone && !mobile ? phone : "");
  return {
    ...EMPTY_BIZCARD,
    name: text(parsed?.name),
    company: text(parsed?.organization),
    department: text(parsed?.department),
    position: text(parsed?.title),
    mobile,
    tel,
    fax: text(parsed?.fax),
    email: text(parsed?.email),
    address: text(parsed?.address),
    website: text(parsed?.website)
  };
}

export function cardFromApi(card) {
  return {
    name: text(card?.name),
    company: text(card?.company),
    department: text(card?.department),
    position: text(card?.position),
    mobile: text(card?.mobile),
    tel: text(card?.tel),
    fax: text(card?.fax),
    email: text(card?.email),
    address: text(card?.address),
    website: text(card?.website)
  };
}

export function reconcileBizcardCard(remoteCard, localCard) {
  const remote = cardFromApi(remoteCard);
  const local = localCard || EMPTY_BIZCARD;
  const remoteName = remote.name;
  const remotePosition = remote.position;
  let name = remoteName;
  let position = remotePosition;
  let company = remote.company || "";
  if (isTitlePhrase(remoteName) && isPersonName(remotePosition)) {
    name = collapseHangulName(remotePosition);
    position = remoteName;
  } else if (isTitlePhrase(remoteName) && isPersonName(local.name)) {
    name = local.name;
    position = isTitlePhrase(local.position) ? local.position : remoteName;
  } else if (!isPersonName(remoteName) && isPersonName(local.name)) {
    name = local.name;
    if (!position) position = local.position;
  } else if (!name && local.name) {
    name = local.name;
  }
  if (!position && local.position && isPersonName(name)) position = local.position;
  // 회사명(주/유/사 등)이 이름으로 잘못 들어가면 회사로 이동
  if (
    name &&
    !isPersonName(name) &&
    /(주식회사|유한회사|사단법인|재단법인|\(주\)|㈜|\(유\)|\(사\)|\(재\)|Inc\b|Ltd\b|Co\.|Corp|LLC\b)/i.test(name) &&
    !company
  ) {
    company = name;
    name = local.name || "";
  }

  const filled = { ...remote, name, position, company };
  for (const key of Object.keys(EMPTY_BIZCARD)) {
    if (!filled[key] && local[key]) filled[key] = local[key];
  }
  // TEL/FAX가 바뀐 케이스를 자동 복구 (서버/모델이 실수할 때)
  if (!filled.tel && filled.fax && local.tel && filled.fax === local.tel) {
    filled.tel = filled.fax;
    filled.fax = local.fax || "";
  }
  if (!filled.mobile && filled.fax && local.mobile && filled.fax === local.mobile) {
    filled.mobile = filled.fax;
    filled.fax = local.fax || "";
  }
  return filled;
}

export function localBizcardScan(ocrText, blocks) {
  const card = cardFromParser(parseBizcardFromText(ocrText, blocks));
  const trust = estimateLocalTrust(card);
  return {
    card,
    trust,
    provider: "local"
  };
}

function estimateLocalTrust(card) {
  const notes = [];
  let score = 8;
  if (card.name && isPersonName(card.name)) {
    score += 18;
    notes.push("이름 후보를 인식했습니다.");
  } else if (card.company) {
    score += 10;
    notes.push("회사명을 우선 인식했습니다.");
  }
  if (card.position && isTitlePhrase(card.position)) {
    score += 10;
    notes.push("직함/직책 후보를 인식했습니다.");
  }
  if (card.department) score += 6;
  if (card.mobile) {
    score += 12;
    notes.push("휴대폰 번호 형식을 확인했습니다.");
  }
  if (card.tel) score += 10;
  if (card.fax) score += 6;
  if (card.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(card.email)) {
    score += 10;
    notes.push("이메일 형식을 확인했습니다.");
  }
  if (card.website) score += 6;
  if (card.address && card.address.length >= 6) score += 8;
  return {
    score: Math.max(0, Math.min(65, score)),
    badge: "기기 분류",
    dbMatched: false,
    placeMatched: false,
    partial: Boolean(card.company || card.tel || card.mobile || card.email || card.address),
    notes: notes.length ? notes : ["기기에서 기본 분류로 채웠습니다. 틀린 칸을 수정해 주세요."]
  };
}

function imagePayload(dataUrl) {
  const raw = String(dataUrl || "");
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(raw);
  if (!match) return { imageBase64: "", mimeType: "" };
  if (match[2].length > 1_500_000) return { imageBase64: "", mimeType: "" };
  return { imageBase64: match[2], mimeType: match[1] };
}

/**
 * OCR 텍스트와 명함 이미지를 Gemini 구조화 파서와 신뢰도 검증에 넘긴다.
 * 서버가 실패하면 기존 정규식 분류로 돌아간다.
 */
export async function structureBizcardScan({ text, imageDataUrl, blocks }) {
  const ocr = String(text || "");
  const image = imagePayload(imageDataUrl);
  const local = localBizcardScan(ocr, blocks);
  if (!ocr.trim() && !image.imageBase64) return local;
  try {
    const res = await fetch(apiUrl("/api/v1/bizcard/scan"), {
      method: "POST",
      headers: vlueAuthHeaders(),
      signal: AbortSignal.timeout(22000),
      body: JSON.stringify({
        text: ocr.slice(0, 6000),
        imageBase64: image.imageBase64,
        mimeType: image.mimeType,
        /** Gemini가 꺼져 있어도 공공 DB/지도 대조는 수행할 수 있게 폴백 카드 제공 */
        fallbackCard: local.card
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok || !data.card) return local;
    return {
      card: reconcileBizcardCard(data.card, local.card),
      trust: {
        score: Number(data.trust?.score) || 0,
        badge: data.trust?.badge || "미확인",
        dbMatched: Boolean(data.trust?.dbMatched),
        placeMatched: Boolean(data.trust?.placeMatched),
        partial: Boolean(data.trust?.partial),
        notes: Array.isArray(data.trust?.notes) ? data.trust.notes : []
      },
      evidence: data.evidence || null,
      provider: data.provider || "server"
    };
  } catch {
    return localBizcardScan(ocr);
  }
}
