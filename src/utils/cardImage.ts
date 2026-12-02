/**
 * Path (relative to the site root) of a self-hosted card image in public/images/cards.
 * A1-036 → images/cards/A1/36.webp. Prefix with import.meta.env.BASE_URL for in-app
 * <img> tags, or with SITE_URL for absolute URLs (og:image).
 */
export function cardImagePath(cardId: string): string {
  const [set, paddedNum] = cardId.split('-')
  return `images/cards/${set}/${parseInt(paddedNum, 10)}.webp`
}
