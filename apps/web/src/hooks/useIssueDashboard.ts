import * as Schema from "effect/Schema";

import { isWebUrl } from "../browser/webUrl";
import { useLocalStorage } from "./useLocalStorage";

/**
 * The web page the Issues button shows instead of the built-in list. Kept out of the client
 * settings because a desktop app that does not know the key drops it when it saves the file.
 */
export function useIssueDashboard() {
  const [address, setAddress] = useLocalStorage("t3code.issueDashboardAddress", "", Schema.String);
  return { address, url: isWebUrl(address) ? address : null, setAddress };
}
