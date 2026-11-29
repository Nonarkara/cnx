// The About page quotes this small summary instead of importing the full
// reference catalogue into the browser. open-data-snapshot.test.ts checks
// its count and Bangkok date against the reviewed bake.
export const OPEN_DATA_SNAPSHOT = {
  /** Deduplicated Thai/English filtered searches, not a national population count. */
  count: 693,
  /** Day of the catalogue's generatedAt in Asia/Bangkok; not an observation date. */
  bakedOn: "2026-11-29",
  bakedOnTh: "29 พ.ย. 2569",
  bakedOnEn: "29 Nov 2026",
} as const;
