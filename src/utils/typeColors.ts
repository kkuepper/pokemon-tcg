// Tailwind classes for Pokémon type pills on /step-up-missions.
import type { PokemonType } from '../data/stepUpMissions'

export const TYPE_PILL: Record<PokemonType, string> = {
  Grass: 'bg-green-100 text-green-800',
  Fire: 'bg-red-100 text-red-800',
  Water: 'bg-sky-100 text-sky-800',
  Lightning: 'bg-yellow-100 text-yellow-800',
  Psychic: 'bg-purple-100 text-purple-800',
  Fighting: 'bg-orange-100 text-orange-900',
  Darkness: 'bg-gray-700 text-white',
  Metal: 'bg-slate-200 text-slate-800',
  Colorless: 'bg-gray-100 text-gray-700',
}
