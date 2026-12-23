export type InvitationTextPart = { text: string; href?: string };

// Full web addresses, www addresses, and common bare website domains. The
// boundary avoids turning the domain inside an email address into a link.
const webAddressPattern = /(?<![\p{L}\p{N}@./_:+-])(?:https?:\/\/[^\s<>"'`]+|www\.[^\s<>"'`]+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:[a-z]{2}|com|org|net|edu|gov|mil|info|biz|travel|hotel|online|site|website|app|dev|museum|name|photo|wedding|events|international|academy|solutions|technology)(?=$|[/?#:\s<>"'`()[\]{},.;!?])(?::\d{1,5})?(?:[/?#][^\s<>"'`]*)?)/giu;
const closingBrackets: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

function trimLinkPunctuation(address: string): string {
  // Keep balanced brackets in legitimate URL paths, for example Wikipedia
  // links, while leaving surrounding sentence punctuation as ordinary text.
  let result = address;
  while (result) {
    const last = result.at(-1)!;
    if (/[.,!?;:]/.test(last)) {
      result = result.slice(0, -1);
      continue;
    }
    const opener = closingBrackets[last];
    if (opener && result.split(last).length > result.split(opener).length) {
      result = result.slice(0, -1);
      continue;
    }
    break;
  }
  return result;
}

function safeWebAddress(text: string): string | undefined {
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

export function splitInvitationText(text: string): InvitationTextPart[] {
  const parts: InvitationTextPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(webAddressPattern)) {
    const address = trimLinkPunctuation(match[0]);
    const href = safeWebAddress(address);
    if (!href) continue;
    const start = match.index;
    if (start > cursor) parts.push({ text: text.slice(cursor, start) });
    parts.push({ text: address, href });
    cursor = start + address.length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}
