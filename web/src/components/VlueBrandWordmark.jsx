import { VLUE_BRAND_WORDMARK } from "../lib/vlueBrandWordmark.js";
import VlueGeometricWordmark from "./VlueGeometricWordmark.jsx";
import "./vlue-brand-wordmark.css";

/**
 * 브랜드 워드마크 — 기하학 PNG 워드마크 (aria/title: VLUE).
 */
export default function VlueBrandWordmark({
  className = "",
  style,
  as: Tag = "span",
  ...rest
}) {
  return (
    <Tag
      className={`vlue-brand-wordmark ${className}`.trim()}
      style={style}
      aria-label={VLUE_BRAND_WORDMARK}
      {...rest}
    >
      <VlueGeometricWordmark
        decorative
        className="vlue-brand-wordmark__mark"
        title={VLUE_BRAND_WORDMARK}
      />
    </Tag>
  );
}
