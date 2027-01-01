import { isLoopbackHost } from "@t3tools/shared/preview";
import * as Schema from "effect/Schema";

import { isWebUrl } from "../browser/webUrl";
import { useLocalStorage } from "./useLocalStorage";

function issueDashboardUrl(address: string, appProtocol: string): string | null {
  if (!isWebUrl(address)) return null;
  const { protocol, hostname } = new URL(address);
  // Browsers block an http frame in an https page. The desktop app's own scheme allows it.
  const blocked = appProtocol === "https:" && protocol === "http:" && !isLoopbackHost(hostname);
  return blocked ? null : address;
}

/**
 * The web page the Issues button shows instead of the built-in list. Kept out of the client
 * settings because a desktop app that does not know the key drops it when it saves the file.
 */
export function useIssueDashboard() {
  const [address, setAddress] = useLocalStorage("t3code.issueDashboardAddress", "", Schema.String);
  return { address, url: issueDashboardUrl(address, window.location.protocol), setAddress };
}
