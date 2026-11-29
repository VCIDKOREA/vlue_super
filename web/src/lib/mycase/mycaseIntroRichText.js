import {
  dispatchCommentHashtag,
  dispatchCommentMention,
  normalizeCommentHashtag,
  normalizeCommentMention
} from "../showcase/commentRichText.js";

/** http(s) · www. · 도메인(vlue.kr) · 이메일 · #태그 · @아이디 */
const INTRO_TOKEN_RE =
  /(https?:\/\/[^\s]+|www\.[^\s]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|[#＠@][^\s#@＠]+|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:kr|com|net|org|io|app|co|me|tv|info|biz|dev|ai|shop)(?:\/[^\s]*)?)/giu;

function splitEdgePunctuation(token) {
  const matched = String(token || "").match(/^(.*?)([.,;:!?)]*)$/);
  return { core: matched?.[1] || token, tail: matched?.[2] || "" };
}

/**
 * @returns {Array<{ type: 'text'|'url'|'hashtag'|'mention', value: string, raw: string, href?: string }>}
 */
export function parseIntroRichText(raw) {
  const text = String(raw || "");
  if (!text) return [];
  const parts = [];
  let last = 0;
  let m;
  const re = new RegExp(INTRO_TOKEN_RE.source, INTRO_TOKEN_RE.flags);
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      parts.push({ type: "text", value: text.slice(last, m.index), raw: text.slice(last, m.index) });
    }
    const token = m[1];
    const { core, tail } = splitEdgePunctuation(token);
    const mark = core[0];
    if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(core)) {
      parts.push({ type: "text", value: token, raw: token });
    } else if (/^https?:\/\//i.test(core)) {
      parts.push({ type: "url", value: core, raw: core, href: core });
      if (tail) parts.push({ type: "text", value: tail, raw: tail });
    } else if (/^www\./i.test(core)) {
      parts.push({ type: "url", value: core, raw: core, href: `https://${core}` });
      if (tail) parts.push({ type: "text", value: tail, raw: tail });
    } else if (
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:kr|com|net|org|io|app|co|me|tv|info|biz|dev|ai|shop)(?:\/[^\s]*)?$/i.test(
        core
      )
    ) {
      parts.push({ type: "url", value: core, raw: core, href: `https://${core}` });
      if (tail) parts.push({ type: "text", value: tail, raw: tail });
    } else if (mark === "#") {
      const body = core.slice(1);
      if (body) parts.push({ type: "hashtag", value: body, raw: core });
      else parts.push({ type: "text", value: core, raw: core });
      if (tail) parts.push({ type: "text", value: tail, raw: tail });
    } else if (mark === "@" || mark === "＠") {
      const body = core.slice(1).replace(/^@+/, "");
      if (body) parts.push({ type: "mention", value: body, raw: core });
      else parts.push({ type: "text", value: core, raw: core });
      if (tail) parts.push({ type: "text", value: tail, raw: tail });
    } else {
      parts.push({ type: "text", value: token, raw: token });
    }
    last = m.index + token.length;
  }
  if (last < text.length) {
    parts.push({ type: "text", value: text.slice(last), raw: text.slice(last) });
  }
  return parts.length ? parts : [{ type: "text", value: text, raw: text }];
}

export const INTRO_PREVIEW_LINES = 4;

export function splitIntroLines(text) {
  return String(text || "").split("\n");
}

export function introNeedsMoreLines(text, maxLines = INTRO_PREVIEW_LINES) {
  return splitIntroLines(text).length > maxLines;
}

export function clipIntroLines(text, maxLines = INTRO_PREVIEW_LINES) {
  return splitIntroLines(text).slice(0, maxLines).join("\n");
}

export function openIntroHashtag(tag) {
  const bare = normalizeCommentHashtag(tag);
  if (bare) dispatchCommentHashtag(bare);
}

export function openIntroMention(handle) {
  const bare = normalizeCommentMention(handle);
  if (bare) dispatchCommentMention(bare);
}
