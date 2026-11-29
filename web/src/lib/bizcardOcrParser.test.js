import assert from "node:assert/strict";
import { isPersonName, isTitlePhrase, parseBizcardFromText } from "./bizcardOcrParser.js";
import { guideHoldReady } from "./bizcardAutoDetect.js";
import { reconcileBizcardCard } from "./bizcardStructuredScan.js";

const card = parseBizcardFromText(
  "주식회사 브이엘유이\n이종근\n대표이사\n010-8014-4666\nceo@vlue.kr\n서울시 강남구 테헤란로 1"
);
assert.equal(card.name, "이종근");
assert.equal(card.title, "대표이사");
assert.match(card.organization, /브이엘유이/);
assert.equal(card.mobile, "010-8014-4666");
assert.equal(card.phone, "010-8014-4666");
assert.equal(card.email, "ceo@vlue.kr");

const swappedOrder = parseBizcardFromText("센터장\n김철수\n010-4966-8746");
assert.equal(swappedOrder.name, "김철수");
assert.equal(swappedOrder.title, "센터장");

const sameLine = parseBizcardFromText("홍길동 대표이사\n(주)블루\n02-123-4567");
assert.equal(sameLine.name, "홍길동");
assert.equal(sameLine.title, "대표이사");
assert.match(sameLine.organization, /블루/);
assert.equal(sameLine.tel, "02-123-4567");
assert.equal(sameLine.phone, "02-123-4567");

const labeled = parseBizcardFromText("TEL. 02-123-4567  FAX. 02-555-7777\nM. 010-8014-4666");
assert.equal(labeled.mobile, "010-8014-4666");
assert.equal(labeled.tel, "02-123-4567");
assert.equal(labeled.fax, "02-555-7777");

const titleFirst = parseBizcardFromText("대표이사\n이상민");
assert.equal(titleFirst.name, "이상민");
assert.equal(titleFirst.title, "대표이사");
assert.equal(isPersonName("이상민"), true);
assert.equal(isTitlePhrase("이상민"), false);
assert.equal(isTitlePhrase("대표이사"), true);

const english = parseBizcardFromText("Jane Doe\nDirector\nACME Inc");
assert.equal(english.name, "Jane Doe");
assert.equal(english.title, "Director");
assert.match(english.organization, /ACME/);

const sized = parseBizcardFromText("삼성\n이종근\n부장", [
  { text: "삼성", box: { x: 10, y: 8, w: 20, h: 6 } },
  { text: "이종근", box: { x: 10, y: 30, w: 40, h: 16 } },
  { text: "부장", box: { x: 10, y: 50, w: 16, h: 6 } }
]);
assert.equal(sized.name, "이종근");
assert.equal(sized.title, "부장");

const dept = parseBizcardFromText("박민수\n영업팀 과장");
assert.equal(dept.name, "박민수");
assert.equal(dept.title, "영업팀 과장");
assert.equal(dept.department, "영업팀");

const fixed = reconcileBizcardCard(
  { name: "대표이사", position: "이종근", company: "브이엘유이", mobile: "010-8014-4666" },
  { name: "이종근", position: "대표이사", company: "브이엘유이", mobile: "" }
);
assert.equal(fixed.name, "이종근");
assert.equal(fixed.position, "대표이사");
assert.equal(fixed.mobile, "010-8014-4666");

const sig = [10, 20, 30];
assert.equal(
  guideHoldReady([
    { present: true, signature: sig },
    { present: true, signature: [11, 20, 31] },
    { present: true, signature: [10, 21, 30] },
    { present: true, signature: [12, 19, 30] }
  ]),
  true
);
assert.equal(
  guideHoldReady([
    { present: true, signature: sig },
    { present: true, signature: [40, 80, 10] },
    { present: true, signature: sig },
    { present: true, signature: sig }
  ]),
  false
);
