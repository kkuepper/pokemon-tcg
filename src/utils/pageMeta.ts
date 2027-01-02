// Client-side page meta. Titles and descriptions come from src/siteMeta.json,
// the same file scripts/seoMeta.js uses for the prerendered HTML and sitemap.
// cardMeta mirrors scripts/seoMeta.js; scripts/prerender.test.js checks both agree.
import siteMeta from '../siteMeta.json'
import { isMissionReward, RARITY_LABELS, type Card } from '../types/card'
import { cardToSlug } from './slug'
import { cardImagePath } from './cardImage'

export const SITE_URL = 'https://kkuepper.github.io/pokemon-tcg'

export interface PageMeta {
  path: string
  title: string
  description: string
  /** Absolute thumbnail URL for og:image / twitter:image (card pages only). */
  image?: string
  /** Keep the page out of search results (<meta name="robots" content="noindex">), e.g. an unknown deck slug. */
  noindex?: boolean
}

export const HOME_META: PageMeta = siteMeta.home
export const META_DECKS_META: PageMeta = siteMeta.metaDecks
export const TRACKER_META: PageMeta = siteMeta.tracker
export const STEP_UP_MISSIONS_META: PageMeta = siteMeta.stepUpMissions
export const LIMITED_BATTLES_META: PageMeta = siteMeta.limitedBattles
export const PRIVACY_META: PageMeta = siteMeta.privacy

function formatPct(rate: number): string {
  const pct = rate * 100
  const str = pct >= 1 ? pct.toFixed(2) : pct.toFixed(4)
  return str.replace(/\.?0+$/, '') + '%'
}

/** Public URL of the card thumbnail: A1-036 → …/images/cards/A1/36.webp (same files as TrackerView). */
export function cardImageUrl(card: Card): string {
  return `${SITE_URL}/${cardImagePath(card.id)}`
}

export function cardMeta(card: Card): PageMeta {
  const mission = isMissionReward(card)
  const label = `${card.id}, ${RARITY_LABELS[card.rarity] ?? card.rarity}`
  return {
    path: `/${cardToSlug(card)}`,
    title: mission ? `${card.name} (${card.id}) — Mission reward` : `${card.name} (${card.id}) — Pack Odds`,
    description: mission
      ? `${card.name} (${label}) is a mission reward in ${card.setName}, not pulled from a booster pack.`
      : `Pull rate for ${card.name} (${label}) from ${card.setName}: ${formatPct(card.perPackRate)} per pack. Find pack odds for every card in Pokémon TCG Pocket.`,
    image: cardImageUrl(card),
  }
}

/**
 * Which meta App.vue should apply for the home/card route. Returns null while
 * a card slug is in the URL but the card is not resolved yet (cards.json still
 * loading, or failed): the prerendered card tags must stay as they are rather
 * than flash to — or get stuck on — the homepage tags.
 */
export function metaForAppRoute({
  slug,
  selectedCard,
}: {
  slug: string | string[] | undefined
  selectedCard: Card | null
}): PageMeta | null {
  if (selectedCard) return cardMeta(selectedCard)
  const hasSlug = Array.isArray(slug) ? slug.length > 0 : !!slug
  return hasSlug ? null : HOME_META
}

export function pageUrl(path: string): string {
  return path === '/' ? `${SITE_URL}/` : `${SITE_URL}${path}`
}

/** Set a <meta> tag's content, creating it if missing; null removes it. */
function setMeta(doc: Document, attr: 'name' | 'property', key: string, content: string | null) {
  let el = doc.querySelector(`meta[${attr}="${key}"]`)
  if (content === null) {
    el?.remove()
    return
  }
  if (!el) {
    el = doc.createElement('meta')
    el.setAttribute(attr, key)
    doc.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

/**
 * Update document title, description, canonical, Open Graph and Twitter tags
 * after client-side navigation. og:image / twitter:image are removed on pages
 * without an image so a card thumbnail does not linger after leaving a card.
 */
export function applyPageMeta(meta: PageMeta, docArg?: Document) {
  // No document during the build-time prerender; prerender.js writes the head there.
  const doc = docArg ?? (typeof document === 'undefined' ? null : document)
  if (!doc) return
  const url = pageUrl(meta.path)
  const image = meta.image ?? null
  doc.title = meta.title
  setMeta(doc, 'name', 'description', meta.description)
  setMeta(doc, 'property', 'og:title', meta.title)
  setMeta(doc, 'property', 'og:description', meta.description)
  setMeta(doc, 'property', 'og:url', url)
  setMeta(doc, 'property', 'og:image', image)
  setMeta(doc, 'name', 'twitter:card', 'summary')
  setMeta(doc, 'name', 'twitter:title', meta.title)
  setMeta(doc, 'name', 'twitter:description', meta.description)
  setMeta(doc, 'name', 'twitter:image', image)
  setMeta(doc, 'name', 'robots', meta.noindex ? 'noindex' : null)
  doc.querySelector('link[rel="canonical"]')?.setAttribute('href', url)
}
