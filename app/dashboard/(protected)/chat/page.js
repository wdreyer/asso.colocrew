import WebChatInbox from "@/src/components/dashboard/WebChatInbox";
import { siteAlertSettings } from "@/src/lib/serverWebChat";

export default function ChatPage() {
  return <WebChatInbox alertsConfigured={Boolean(siteAlertSettings())} />;
}
