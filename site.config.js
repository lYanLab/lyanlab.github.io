/** Public site flags. Production defaults stay off until each channel exists. */
export const site = {
  url: "https://lyanlab.github.io",
  emailLive: false,
  formLive: false,
  videoLive: false,
  supportLive: false,
  /** Filled only when a real Ko-fi page exists. Never invent a slug. */
  kofiUrl: "",
  /** Public donation address only, and only once it exists. */
  walletAddress: "",
};
