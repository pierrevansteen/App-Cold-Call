const PLATFORMS = [
  [/meet\.google\.com\/[a-z]{3}-/, "meet"],
  [/teams\.(microsoft|live)\.com/, "teams"],
  [/zoom\.us\/(wc|j)\//, "zoom"],
];
export const platformOf = (url = "") => PLATFORMS.find(([re]) => re.test(url))?.[1] ?? null;
