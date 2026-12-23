import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { forkJoin, map, Observable, switchMap } from 'rxjs';
import {
  DdragonChampion,
  DdragonFile,
  DdragonItem,
  LolChampion,
  LolGameData,
  LolItem,
} from '../models/lol.models';

// Riot's public static data: no API key needed, and it allows requests from any site.
const DDRAGON_URL = 'https://ddragon.leagueoflegends.com';
const LOCALE = 'es_ES';

const SUMMONERS_RIFT = '11';
/** Items for other game modes reuse the Summoner's Rift flag, but have longer ids. */
const MAX_ITEM_ID = 9999;
/** The basic boots, which every other pair is built from. */
const BASIC_BOOTS = '1001';
/** Cheaper finished items are starting, support or consumable ones. */
const LEGENDARY_MIN_GOLD = 1500;

/** Named effects that several items share without excluding each other. */
const SHARED_EFFECTS = new Set(['Heridas graves', 'ACTIVA']);
/** Limits that the data does not expose: armor and magic penetration items. */
const PENETRATION_GROUPS: Record<string, string[]> = {
  armorPenetration: ['3033', '3036', '6694', '3071', '3302'],
  magicPenetration: ['3135', '3137', '8010', '3302'],
};

@Injectable({ providedIn: 'root' })
export class LolService {
  private readonly http = inject(HttpClient);

  /** Champions and Summoner's Rift items of the latest patch. */
  getGameData(): Observable<LolGameData> {
    return this.http.get<string[]>(`${DDRAGON_URL}/api/versions.json`).pipe(
      switchMap(([version]) => {
        const base = `${DDRAGON_URL}/cdn/${version}/data/${LOCALE}`;
        return forkJoin({
          champions: this.http.get<DdragonFile<DdragonChampion>>(`${base}/champion.json`),
          items: this.http.get<DdragonFile<DdragonItem>>(`${base}/item.json`),
        }).pipe(map(({ champions, items }) => toGameData(version, champions.data, items.data)));
      })
    );
  }
}

export function toGameData(
  version: string,
  champions: Record<string, DdragonChampion>,
  items: Record<string, DdragonItem>
): LolGameData {
  const sellable = Object.entries(items).filter(([id, item]) => isSoldInTheRift(id, item));
  const boots = sellable.filter(([, item]) => item.from?.includes(BASIC_BOOTS));
  const bootIds = new Set([BASIC_BOOTS, ...boots.map(([id]) => id)]);

  const legendaries = sellable.filter(
    ([id, item]) =>
      item.gold.total >= LEGENDARY_MIN_GOLD &&
      !bootIds.has(id) &&
      !item.from?.some((component) => bootIds.has(component)) &&
      // Some finished items turn into another one by themselves: those still count.
      !item.into?.some((upgrade) => items[upgrade]?.gold.purchasable)
  );

  return {
    version,
    champions: Object.values(champions).map((champion) => toChampion(version, champion)),
    boots: boots.map(([id, item]) => toItem(version, id, item)),
    legendaries: legendaries.map(([id, item]) => toItem(version, id, item)),
  };
}

function isSoldInTheRift(id: string, item: DdragonItem): boolean {
  return (
    Number(id) <= MAX_ITEM_ID &&
    item.maps[SUMMONERS_RIFT] &&
    item.gold.purchasable &&
    item.inStore !== false &&
    !item.requiredChampion &&
    !item.requiredAlly
  );
}

function toChampion(version: string, { id, name, title, image }: DdragonChampion): LolChampion {
  return {
    id,
    name,
    title,
    icon: `${DDRAGON_URL}/cdn/${version}/img/champion/${image.full}`,
    splashes: ['centered', 'splash'].map(
      (folder) => `${DDRAGON_URL}/cdn/img/champion/${folder}/${id}_0.jpg`
    ),
  };
}

function toItem(version: string, id: string, item: DdragonItem): LolItem {
  const effects = [...item.description.matchAll(/<(?:passive|active)>(.*?)<\//g)]
    .map(([, name]) => name)
    .filter((name) => !SHARED_EFFECTS.has(name));
  const penetration = Object.keys(PENETRATION_GROUPS).filter((group) =>
    PENETRATION_GROUPS[group].includes(id)
  );
  return {
    id,
    name: item.name,
    gold: item.gold.total,
    icon: `${DDRAGON_URL}/cdn/${version}/img/item/${item.image.full}`,
    groups: [...new Set([...effects, ...penetration])],
  };
}
