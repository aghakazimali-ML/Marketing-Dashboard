export const AUDIENCE_DIMENSIONS = ["LOCATION", "JOB_FUNCTION", "SENIORITY", "INDUSTRY", "COMPANY_SIZE"] as const;
export type AudienceDimension = (typeof AUDIENCE_DIMENSIONS)[number];
export const AUDIENCE_LABEL: Record<AudienceDimension, string> = {
  LOCATION: "Location",
  JOB_FUNCTION: "Job function",
  SENIORITY: "Seniority",
  INDUSTRY: "Industry",
  COMPANY_SIZE: "Company size",
};
