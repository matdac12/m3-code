import { CircleDotDashedIcon, CircleSlashIcon, HourglassIcon, UnplugIcon } from "~/classicIcons";
import { cn } from "~/lib/utils";
import { WorkingMark } from "../chat/ActivityMark";
import {
  AlarmClockFilledIcon,
  CircleAlertFilledIcon,
  CircleCheckFilledIcon,
  CircleHelpFilledIcon,
  ShieldAlertFilledIcon,
  UserAlertFilledIcon,
  UserFilledIcon,
} from "../Icons";

/** Rows show these without a word, so no two statuses may differ by color alone. */
const TOP_STATUS_ICONS = {
  connection: UnplugIcon,
  working: WorkingMark,
  waiting: CircleDotDashedIcon,
  input: CircleHelpFilledIcon,
  action: UserAlertFilledIcon,
  request: UserFilledIcon,
  approval: ShieldAlertFilledIcon,
  failed: CircleAlertFilledIcon,
  limited: HourglassIcon,
  blocked: CircleSlashIcon,
  done: CircleCheckFilledIcon,
  woke: AlarmClockFilledIcon,
} as const;

export type TopStatusIconName = keyof typeof TOP_STATUS_ICONS;

export function TopStatusIcon(props: { icon: TopStatusIconName; className: string }) {
  const Icon = TOP_STATUS_ICONS[props.icon];
  // Icons center on the line box; Inter's caps sit half a pixel above its middle.
  return <Icon aria-hidden className={cn("shrink-0 -translate-y-[0.5px]", props.className)} />;
}
