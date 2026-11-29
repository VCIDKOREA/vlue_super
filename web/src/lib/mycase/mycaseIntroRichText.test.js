import assert from "node:assert/strict";
import { parseIntroRichText } from "./mycaseIntroRichText.js";

const plain = parseIntroRichText("회사 소개입니다");
assert.equal(plain.length, 1);
assert.equal(plain[0].type, "text");

const domain = parseIntroRichText("vlue.kr");
assert.equal(domain.length, 1);
assert.equal(domain[0].type, "url");
assert.equal(domain[0].raw, "vlue.kr");
assert.equal(domain[0].href, "https://vlue.kr");

const mixed = parseIntroRichText("공식 주소 vlue.kr 입니다");
assert.deepEqual(
  mixed.map((part) => part.type),
  ["text", "url", "text"]
);
assert.equal(mixed[1].href, "https://vlue.kr");
assert.equal(mixed[0].value, "공식 주소 ");
assert.equal(mixed[2].value, " 입니다");

const web = parseIntroRichText("www.vlue.kr");
assert.equal(web[0].type, "url");
assert.equal(web[0].href, "https://www.vlue.kr");

const mail = parseIntroRichText("ceo@vlue.kr");
assert.equal(mail.length, 1);
assert.equal(mail[0].type, "text");
