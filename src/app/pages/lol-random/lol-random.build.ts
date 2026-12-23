import { LolChampion, LolGameData, LolItem } from '../../core/models/lol.models';

export const BUILD_SIZE = 6;

/** Cassiopeia has a tail: the shop does not sell her boots. */
const BOOTLESS_CHAMPIONS = new Set(['Cassiopeia']);

export interface LolBuild {
  champion: LolChampion;
  items: LolItem[];
}

/** Any champion with any items, as long as the shop would allow buying them together. */
export function randomBuild(
  { champions, boots, legendaries }: LolGameData,
  previousChampionId?: string,
  random: () => number = Math.random
): LolBuild {
  const candidates = champions.filter((champion) => champion.id !== previousChampionId);
  const champion = candidates[Math.floor(random() * candidates.length)];

  const items: LolItem[] = BOOTLESS_CHAMPIONS.has(champion.id)
    ? []
    : shuffle(boots, random).slice(0, 1);
  for (const item of shuffle(legendaries, random)) {
    if (items.length === BUILD_SIZE) break;
    const clashes = items.some((owned) =>
      owned.groups.some((group) => item.groups.includes(group))
    );
    if (!clashes) items.push(item);
  }

  return { champion, items: shuffle(items, random) };
}

export function shuffle<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
