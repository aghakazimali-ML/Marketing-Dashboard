import { DASHBOARD_NAME } from "@/lib/brand";
import { getEnv } from "@/lib/config";

/** Details of the organisation operating this installation, shown on the Privacy page. Set via COMPANY_* / SUPPORT_EMAIL env vars. */
export function getLegalInfo() {
  const env = getEnv();
  return {
    product: DASHBOARD_NAME,
    company: env.COMPANY_NAME?.trim() || DASHBOARD_NAME,
    address: env.COMPANY_ADDRESS?.trim() || null,
    country: env.COMPANY_COUNTRY?.trim() || null,
    supportEmail: env.SUPPORT_EMAIL?.trim() || null,
    effective: env.LEGAL_EFFECTIVE_DATE?.trim() || "1 January 2027",
  };
}

export type LegalInfo = ReturnType<typeof getLegalInfo>;
