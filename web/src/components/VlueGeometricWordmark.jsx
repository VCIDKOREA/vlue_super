import wordmarkUrl from "../assets/vlue-geometric-wordmark.png";

/** Spaced crop size (VL kept, L–U / U–E opened slightly). */
/** VL intact; original U; L–U tightened; U–E spaced. */
export const VLUE_GEOMETRIC_WORDMARK_SIZE = { w: 444, h: 190 };

/**
 * 사용자 원본 워드마크 — PNG (간격 조정본).
 * 색은 타일 로고와 동일 #2563eb.
 */
export function VlueGeometricWordmark({
  className = "",
  title = "VLUE",
  decorative = false,
  ...rest
}) {
  const { w, h } = VLUE_GEOMETRIC_WORDMARK_SIZE;
  return (
    <img
      src={wordmarkUrl}
      alt={decorative ? "" : title}
      aria-hidden={decorative ? true : undefined}
      width={w}
      height={h}
      draggable={false}
      className={className}
      style={{ aspectRatio: `${w} / ${h}` }}
      {...rest}
    />
  );
}

export default VlueGeometricWordmark;
