import { escapeHtml } from "lib/notifications/templates/layout";

/**
 * Plain text to the editor's stored HTML: one escaped paragraph per line, so
 * text a product sends (which may quote crawled page content) never injects
 * markup. Matches how the Runa MCP server stores agent-written text
 */
export const plainTextToHtml = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
