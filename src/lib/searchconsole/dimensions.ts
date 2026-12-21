/** Client-safe constants (the parser itself needs Node-only code). */
export type Dimension = "QUERY" | "PAGE" | "COUNTRY" | "DEVICE" | "APPEARANCE";
export const DIMENSIONS: Dimension[] = ["QUERY", "PAGE", "COUNTRY", "DEVICE", "APPEARANCE"];
export const DIMENSION_LABEL: Record<Dimension, string> = {
  QUERY: "Queries",
  PAGE: "Pages",
  COUNTRY: "Countries",
  DEVICE: "Devices",
  APPEARANCE: "Search appearance",
};
