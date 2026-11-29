/**
 * 종이 명함 OCR 텍스트 → 연락처 필드 휴리스틱 파서
 * @param {string} ocrText
 * @returns {{
 *   name: string,
 *   organization: string,
 *   title: string,
 *   phone: string,
 *   fax: string,
 *   email: string,
 *   website: string,
 *   address: string,
 *   department: string,
 *   rawText: string
 * }}
 */
export function parseBizcardFromText(ocrText, blocks) {
  const rawText = String(ocrText || "");
  const entries = entriesFrom(rawText, blocks);
  const lines = entries.map((entry) => entry.text);

  const emailRe = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const urlRe = /(?:https?:\/\/)?(?:www\.)?[a-z0-9][-a-z0-9.]+\.[a-z]{2,}(?:\/\S*)?/i;
  const faxLabelRe = /(?:팩스|facsimile|fax|F\.?\s*A\.?\s*X|F\.)/i;
  const phoneLabelRe = /(?:대표\s*전화|대표번호|전화|tel|T\.|phone|office)/i;
  const mobileLabelRe = /(?:휴대|핸드폰|휴대폰|모바일|mobile|cell|hp|h\.p|cp|c\.p|m\.)/i;
  const addrLabelRe = /(?:주소|addr|address)/i;
  const labelTokenRe =
    /(?:팩스|facsimile|fax|F\.?\s*A\.?\s*X|F\.|대표\s*전화|대표번호|전화|tel|T\.|phone|office|휴대|핸드폰|휴대폰|모바일|mobile|cell|hp|h\.p|cp|c\.p|m\.)/gi;

  let email = "";
  let website = "";
  let mobile = "";
  let tel = "";
  let fax = "";
  let address = "";
  let organization = "";
  let title = "";
  let name = "";

  const used = new Set();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const em = line.match(emailRe);
    if (em && !email) {
      email = em[0];
      used.add(i);
      continue;
    }
  }

  for (let i = 0; i < lines.length; i++) {
    if (used.has(i)) continue;
    const line = lines[i];
    if (email && line.includes(email)) {
      used.add(i);
      continue;
    }
    const url = line.match(urlRe);
    if (url && !website && !line.includes("@")) {
      let u = url[0];
      if (!/^https?:\/\//i.test(u)) u = u.replace(/^www\./i, "");
      website = u;
      used.add(i);
    }
  }

  for (let i = 0; i < lines.length; i++) {
    if (used.has(i)) continue;
    const line = lines[i];
    const phones = line.match(
      /(?:\+?82[-\s]?)?0?1[016789][-\s]?\d{3,4}[-\s]?\d{4}|(?:\+?82[-\s]?)?0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{4}/g
    );
    if (!phones?.length) continue;
    const labeled = assignPhonesByNearestLabel(line, phones, { labelTokenRe, faxLabelRe, phoneLabelRe, mobileLabelRe });
    if (labeled.any) {
      if (labeled.mobile && !mobile) mobile = labeled.mobile;
      if (labeled.tel && !tel) tel = labeled.tel;
      if (labeled.fax && !fax) fax = labeled.fax;
      used.add(i);
      continue;
    }
    // 라벨이 없는 경우: 휴대 우선, 그 다음 유선, 마지막 팩스 후보
    for (const p of phones) {
      const n = normalizePhone(p);
      if (isMobilePhone(n) && !mobile) {
        mobile = n;
        used.add(i);
      } else if (!isMobilePhone(n) && !tel) {
        tel = n;
        used.add(i);
      } else if (!isMobilePhone(n) && !fax) {
        fax = n;
        used.add(i);
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    if (used.has(i)) continue;
    const line = lines[i];
    if (addrLabelRe.test(line) || looksLikeAddress(line)) {
      const cleaned = line.replace(addrLabelRe, "").replace(/^[:\s]+/, "").trim() || line;
      address = address ? `${address} ${cleaned}` : cleaned;
      used.add(i);
      /* 다음 줄이 주소 연속이면 병합 */
      if (i + 1 < lines.length && !used.has(i + 1) && looksLikeAddressContinuation(lines[i + 1])) {
        address = `${address} ${lines[i + 1]}`;
        used.add(i + 1);
      }
    }
  }

  const identity = assignIdentity(entries.filter((_, i) => !used.has(i)));
  name = identity.name;
  organization = identity.organization;
  title = identity.title;

  return {
    name: name.trim(),
    organization: organization.trim(),
    title: title.trim(),
    department: identity.department.trim(),
    mobile: mobile.trim(),
    tel: tel.trim(),
    phone: (mobile || tel).trim(),
    fax: fax.trim(),
    email: email.trim(),
    website: website.trim(),
    address: address.trim(),
    rawText
  };
}

function normalizePhone(raw) {
  const d = String(raw || "").replace(/[^\d+]/g, "");
  if (!d) return "";
  if (d.startsWith("+82")) {
    return `0${d.slice(3)}`.replace(/(\d{2,3})(\d{3,4})(\d{4})/, "$1-$2-$3");
  }
  if (d.startsWith("82") && d.length >= 10) {
    return `0${d.slice(2)}`.replace(/(\d{2,3})(\d{3,4})(\d{4})/, "$1-$2-$3");
  }
  const digits = d.replace(/\D/g, "");
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{4})(\d{4})/, "$1-$2-$3");
  if (digits.length === 10) return digits.replace(/(\d{2,3})(\d{3,4})(\d{4})/, "$1-$2-$3");
  if (digits.length === 9) return digits.replace(/(\d{2})(\d{3})(\d{4})/, "$1-$2-$3");
  return digits;
}

function isMobilePhone(p) {
  const d = String(p || "").replace(/\D/g, "");
  return /^01[016789]/.test(d);
}

function looksLikeAddress(line) {
  const s = cleanLine(line);
  if (!s || isPersonName(s) || isTitlePhrase(s)) return false;
  if (/(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)/.test(s)) {
    return true;
  }
  if (/(?:로|길)\s*\d/.test(s)) return true;
  if (/\d{1,4}(?:번지|호|층)/.test(s)) return true;
  if (/(?:시|군|구|읍|면)\s+\S/.test(s)) return true;
  if (/[가-힣]{1,8}(?:동|리)\s+\d/.test(s)) return true;
  return /빌딩|타워|아파트|오피스텔/.test(s);
}

function looksLikeAddressContinuation(line) {
  const s = cleanLine(line);
  if (!s || isPersonName(s) || isTitlePhrase(s)) return false;
  return looksLikeAddress(s) || /^\d/.test(s) || /호$|층$|빌딩|타워/.test(s);
}

const TITLE_WORDS = new Set(
  [
    "대표이사",
    "대표",
    "사장",
    "부사장",
    "전무이사",
    "전무",
    "상무이사",
    "상무",
    "이사",
    "본부장",
    "센터장",
    "그룹장",
    "지점장",
    "파트장",
    "팀장",
    "실장",
    "부장",
    "차장",
    "과장",
    "대리",
    "주임",
    "사원",
    "원장",
    "부원장",
    "매니저",
    "디렉터",
    "디자이너",
    "엔지니어",
    "개발자",
    "연구원",
    "책임",
    "수석",
    "선임",
    "프로",
    "컨설턴트",
    "변호사",
    "회계사",
    "세무사",
    "노무사",
    "약사",
    "의사",
    "교수",
    "강사",
    "코치",
    "ceo",
    "cto",
    "cfo",
    "coo",
    "cmo",
    "cpo",
    "vp",
    "founder",
    "president",
    "director",
    "manager",
    "designer",
    "engineer",
    "developer",
    "lead",
    "head"
  ].map((word) => word.toLowerCase())
);

const DEPT_SUFFIX = /(?:팀|본부|센터|사업부|부문|실)$/;

function cleanLine(line) {
  return String(line || "")
    .replace(/[|•·]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function entriesFrom(rawText, blocks) {
  if (Array.isArray(blocks) && blocks.length) {
    return blocks
      .map((block, index) => {
        const text = cleanLine(block?.text ?? block);
        const box = block?.box || {};
        return {
          text,
          h: Number(box.h) || 0,
          y: Number(box.y) || 0,
          index
        };
      })
      .filter((entry) => entry.text)
      .sort((a, b) => a.y - b.y || a.index - b.index)
      .map((entry, index) => ({ ...entry, index }));
  }
  return String(rawText || "")
    .split(/\r?\n/)
    .map(cleanLine)
    .filter(Boolean)
    .map((text, index) => ({ text, h: 0, y: index, index }));
}

export function isTitlePhrase(line) {
  const s = cleanLine(line);
  if (!s || s.length > 24) return false;
  const parts = s.split(/[\s/,+-]+/).filter(Boolean);
  if (!parts.length) return false;
  if (parts.every((part) => TITLE_WORDS.has(part.toLowerCase()))) return true;
  const last = parts[parts.length - 1];
  if (!TITLE_WORDS.has(last.toLowerCase())) return false;
  return parts.slice(0, -1).every((part) => {
    const token = part.toLowerCase();
    return (
      TITLE_WORDS.has(token) ||
      /^(senior|junior|assistant|associate|vice|jr|sr|마케팅|영업|개발|디자인|경영|기획|인사|재무|운영|기술|연구|해외|국내)$/i.test(
        part
      ) ||
      DEPT_SUFFIX.test(part)
    );
  });
}

export function isPersonName(line) {
  const s = cleanLine(line);
  if (!s || isTitlePhrase(s)) return false;
  if (/[0-9@]/.test(s)) return false;
  if (
    /(주식회사|유한회사|사단법인|재단법인|\(주\)|㈜|\(유\)|\(사\)|\(재\)|Inc\b|Ltd\b|Co\.|Corp|LLC\b|회사|그룹|병원|의원)/i.test(
      s
    )
  )
    return false;
  const collapsed = s.replace(/\s/g, "");
  if (DEPT_SUFFIX.test(collapsed)) return false;
  if (/^[가-힣]{2,5}$/.test(collapsed)) return true;
  if (!/^[A-Za-z]/.test(s)) return false;
  const parts = s.split(/\s+/);
  if (parts.some((part) => isTitlePhrase(part))) return false;
  if (parts.length === 1 && parts[0] === parts[0].toUpperCase()) return false;
  if (parts.length === 1) return /^[A-Z][a-z]{1,}$/.test(parts[0]);
  return parts.every((part) => /^[A-Za-z][A-Za-z.'-]+$/.test(part));
}

function assignPhonesByNearestLabel(line, phones, { labelTokenRe, faxLabelRe, phoneLabelRe, mobileLabelRe }) {
  const s = String(line || "");
  const labels = [];
  for (const m of s.matchAll(labelTokenRe)) {
    const token = String(m[0] || "");
    const index = Number(m.index) || 0;
    const type = faxLabelRe.test(token) ? "fax" : mobileLabelRe.test(token) ? "mobile" : phoneLabelRe.test(token) ? "tel" : "";
    if (type) labels.push({ type, index });
  }
  if (!labels.length) return { any: false, mobile: "", tel: "", fax: "" };

  const assigned = { any: true, mobile: "", tel: "", fax: "" };
  for (const raw of phones) {
    const idx = s.indexOf(raw);
    const pos = idx >= 0 ? idx : 9999;
    const nearest = labels
      .filter((l) => l.index <= pos)
      .sort((a, b) => pos - a.index - (pos - b.index))[0];
    const normalized = normalizePhone(raw);
    const kind = nearest?.type || (isMobilePhone(normalized) ? "mobile" : "tel");
    if (kind === "mobile" && !assigned.mobile) assigned.mobile = normalized;
    else if (kind === "tel" && !assigned.tel) assigned.tel = normalized;
    else if (kind === "fax" && !assigned.fax) assigned.fax = normalized;
    else if (!assigned.tel && kind !== "fax") assigned.tel = normalized;
    else if (!assigned.fax) assigned.fax = normalized;
  }
  return assigned;
}

function departmentFrom(line) {
  const matched = cleanLine(line).match(/([가-힣A-Za-z0-9]{1,12}(?:팀|본부|센터|사업부|부문|실))(?![가-힣])/);
  if (!matched) return "";
  if (isTitlePhrase(matched[1])) return "";
  return matched[1];
}

function splitIdentityLine(line) {
  const s = cleanLine(line);
  let matched = s.match(/^([가-힣]{2,5})\s+(.+)$/);
  if (matched && isPersonName(matched[1]) && (isTitlePhrase(matched[2]) || departmentFrom(matched[2]))) {
    return {
      name: matched[1],
      title: isTitlePhrase(matched[2]) ? matched[2] : "",
      department: departmentFrom(matched[2])
    };
  }
  matched = s.match(/^(.+?)\s+([가-힣]{2,5})$/);
  if (matched && isPersonName(matched[2]) && isTitlePhrase(matched[1])) {
    return { name: matched[2], title: matched[1], department: departmentFrom(matched[1]) };
  }
  matched = s.match(/^([A-Za-z][A-Za-z.'-]+(?:\s+[A-Za-z][A-Za-z.'-]+)?)\s*[/,|-]\s*(.+)$/);
  if (matched && isPersonName(matched[1]) && isTitlePhrase(matched[2])) {
    return { name: matched[1], title: matched[2], department: "" };
  }
  matched = s.match(/^(.+?)\s*[/,|-]\s*([A-Za-z].+)$/);
  if (matched && isTitlePhrase(matched[1]) && isPersonName(matched[2])) {
    return { name: matched[2], title: matched[1], department: "" };
  }
  return null;
}

function looksLikeOrganization(line) {
  const s = cleanLine(line);
  if (s.length < 2 || s.length > 40) return false;
  if (isPersonName(s) || isTitlePhrase(s)) return false;
  if (/[0-9]{4,}/.test(s) || s.includes("@")) return false;
  return (
    /(?:주식회사|유한회사|\(주\)|㈜|Inc\b|Ltd\b|Co\.|Corp|그룹|병원|의원|학원|스튜디오|센터|카페)/i.test(s) ||
    /[A-Za-z]{2,}/.test(s) ||
    (s.length >= 4 && !departmentFrom(s))
  );
}

function normalizePersonName(line) {
  const s = cleanLine(line);
  if (/[가-힣]/.test(s) && !/[A-Za-z]/.test(s)) return s.replace(/\s/g, "");
  return s;
}

function pickNamed(entries, titles) {
  if (!entries.length) return null;
  let pool = entries;
  if (titles.length) {
    const ranked = entries.map((entry) => ({
      entry,
      distance: Math.min(...titles.map((title) => Math.abs(title.index - entry.index)))
    }));
    const best = Math.min(...ranked.map((row) => row.distance));
    pool = ranked.filter((row) => row.distance === best).map((row) => row.entry);
  }
  pool.sort((a, b) => b.h - a.h || b.y - a.y);
  return pool[0];
}

function assignIdentity(entries) {
  const consumed = new Set();
  const names = [];
  const titles = [];
  let department = "";
  let organization = "";

  entries.forEach((entry) => {
    const split = splitIdentityLine(entry.text);
    if (!split) return;
    consumed.add(entry.index);
    names.push({ ...entry, text: split.name });
    if (split.title) titles.push({ ...entry, text: split.title });
    if (!department && split.department) department = split.department;
  });

  entries.forEach((entry) => {
    if (consumed.has(entry.index)) return;
    if (isPersonName(entry.text)) {
      names.push(entry);
      return;
    }
    if (isTitlePhrase(entry.text)) {
      titles.push(entry);
      if (!department) department = departmentFrom(entry.text);
      return;
    }
    const dept = departmentFrom(entry.text);
    if (dept && !isPersonName(entry.text)) {
      if (!department) department = dept;
      consumed.add(entry.index);
    }
  });

  const chosen = pickNamed(names, titles);
  const name = chosen ? normalizePersonName(chosen.text) : "";
  let title = "";
  if (titles.length) {
    const nearest = [...titles].sort((a, b) => {
      const ad = chosen ? Math.abs(a.index - chosen.index) : 0;
      const bd = chosen ? Math.abs(b.index - chosen.index) : 0;
      return ad - bd;
    })[0];
    title = nearest?.text || "";
  }

  const orgs = entries.filter((entry) => {
    if (consumed.has(entry.index)) return false;
    if (chosen && entry.index === chosen.index) return false;
    if (titles.some((row) => row.index === entry.index)) return false;
    return looksLikeOrganization(entry.text);
  });
  const branded = orgs.find((entry) =>
    /(?:주식회사|유한회사|\(주\)|㈜|Inc\b|Ltd\b|Co\.|Corp)/i.test(entry.text)
  );
  organization = (branded || orgs.sort((a, b) => b.text.length - a.text.length)[0])?.text || "";
  if (!organization && chosen) {
    const above = names
      .filter((entry) => entry.index !== chosen.index && entry.y <= chosen.y)
      .sort((a, b) => a.y - b.y)[0];
    if (above) organization = above.text;
  }

  if (isTitlePhrase(name) && isPersonName(title)) {
    return { name: normalizePersonName(title), title: name, department, organization };
  }
  return { name, title, department, organization };
}
