/** Names of the provider icons the back office keeps as files (it makes them in this shape). */
const ICON_NAME = /^icon-[a-z0-9-]{1,20}-[0-9a-f]{8}\.webp$/;

export const isIconName = (v: unknown): v is string => typeof v === "string" && ICON_NAME.test(v);
