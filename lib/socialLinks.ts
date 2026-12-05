// Cricmawa's channels, shown in the "Follow us" card and the footer.
// Same list as the 300par site (sunriser/300par/lib/socialLinks.js).
import type { IconName } from "./icons";

export const LINKTREE_URL = "https://linktr.ee/cricmawa1";

export type SocialLink = { key: string; label: string; hint: string; url: string; icon: IconName; bg: string };

// bg = the chip behind the icon.
export const SOCIAL_LINKS: SocialLink[] = [
  {
    key: "instagram",
    label: "Instagram",
    hint: "@cric_mawa_",
    url: "https://www.instagram.com/cric_mawa_/",
    icon: "instagram",
    bg: "linear-gradient(45deg, #f58529, #dd2a7b 55%, #8134af)",
  },
  { key: "twitter", label: "X (Twitter)", hint: "@cricmawa", url: "https://x.com/cricmawa", icon: "x", bg: "#000000" },
  { key: "youtube", label: "YouTube", hint: "@cric_mawa", url: "https://www.youtube.com/@cric_mawa", icon: "youtube", bg: "#ff0000" },
  {
    key: "whatsapp-channel",
    label: "WhatsApp Channel",
    hint: "Daily cricket updates",
    url: "https://whatsapp.com/channel/0029Va9ymy8CBtx5wFzacA0g",
    icon: "whatsapp",
    bg: "#25d366",
  },
  {
    key: "whatsapp-group",
    label: "WhatsApp Group",
    hint: "Chat with the community",
    url: "https://chat.whatsapp.com/EONXlY6J7McHan5gt1Poz1?s=cl&p=a&mlu=4&ilr=4",
    icon: "users",
    bg: "#128c7e",
  },
];
