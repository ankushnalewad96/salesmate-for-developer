import { BaseConnector } from "./base";

/**
 * Meesho adapter.
 *
 * Meesho has no public seller API. Live mode will import the Supplier Panel
 * order and inventory report exports (CSV) from MEESHO_REPORT_DIR. Meesho Ads
 * data is not exposed, so ads are disabled for this marketplace.
 */
export class MeeshoConnector extends BaseConnector {
  id = "meesho" as const;
  name = "Meesho";
  capabilities = { sales: true, inventory: true, ads: false, adWrites: false, buyBox: false };
  requiredCredentials = ["MEESHO_REPORT_DIR"];
}
