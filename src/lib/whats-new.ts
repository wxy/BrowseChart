export const WHATS_NEW_PAGE = 'whats-new/index.html';
export const WHATS_NEW_POPUP = `${WHATS_NEW_PAGE}?popup=1`;
// 仅在发布新公告时更新，避免后续补丁重复提醒。
export const WHATS_NEW_VERSION = '2.0.2';

export function includesWhatsNew(version: string): boolean {
  const installed = version.split('.').map(Number);
  const announcement = WHATS_NEW_VERSION.split('.').map(Number);
  for (const [index, part] of announcement.entries()) {
    const actual = installed[index] ?? 0;
    if (actual !== part) return actual > part;
  }
  return true;
}
