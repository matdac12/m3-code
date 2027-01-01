import { T, useGT } from "gt-react";

import { isWebUrl } from "../../browser/webUrl";
import { useIssueDashboard } from "../../hooks/useIssueDashboard";
import { DraftInput } from "../ui/draft-input";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function IssueDashboardSetting() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const { address, url, setAddress } = useIssueDashboard();
  return (
    <SettingsRow
      {...setting("issue-dashboard")}
      devicePreference
      description={
        <T>
          Show your own web page when you open Issues. Leave it empty to use the built-in list.
          Saved on this device.
        </T>
      }
      status={
        address === "" || url !== null
          ? undefined
          : isWebUrl(address)
            ? gt`Enter an https address. T3 Code is open over https, so the browser blocks http pages. Issues opens the built-in list until then.`
            : gt`Enter an http or https address. Issues opens the built-in list until then.`
      }
      resetAction={
        address !== "" ? (
          <SettingResetButton
            ariaLabel={gt`Clear the issue dashboard address`}
            onClick={() => setAddress("")}
          />
        ) : null
      }
      control={
        <DraftInput
          nativeInput
          size="sm"
          className="w-full sm:w-64"
          aria-label={gt`Issue dashboard address`}
          placeholder="https://issues.example.com"
          autoCapitalize="none"
          spellCheck={false}
          value={address}
          onCommit={(next) => setAddress(next.trim())}
        />
      }
    />
  );
}
