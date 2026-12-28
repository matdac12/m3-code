import { useAtomValue } from "@effect/atom-react";
import type { KeyboardEvent } from "react";

import { composerSubmissionIntentForKey } from "../../composer-logic";
import { useClientSettings } from "../../hooks/useSettings";
import { useSoftwareKeyboardOpen } from "../../hooks/useSoftwareKeyboardOpen";
import { primaryServerKeybindingsAtom } from "../../state/server";

/** Sends a text field with the same keys as the composer. */
export function useSendKey(props: {
  text: string;
  isRunning: boolean;
  onSend: (alternateModifier: boolean) => void;
}) {
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const isSoftwareKeyboardOpen = useSoftwareKeyboardOpen();
  return (event: KeyboardEvent) => {
    const intent = composerSubmissionIntentForKey({
      event: event.nativeEvent,
      keybindings,
      context: {},
      isSoftwareKeyboardOpen,
      isDraftThread: false,
      isRunning: props.isRunning,
      sendShortcut,
      prompt: props.text,
    });
    if (intent !== "foreground" && intent !== "alternate") return;
    event.preventDefault();
    props.onSend(intent === "alternate");
  };
}
