// Raw Data Dragon responses, only with the fields the app reads.
export interface DdragonChampion {
  id: string;
  name: string;
  title: string;
  image: { full: string };
}

export interface DdragonItem {
  name: string;
  description: string;
  from?: string[];
  into?: string[];
  image: { full: string };
  gold: { total: number; purchasable: boolean };
  maps: Record<string, boolean>;
  inStore?: boolean;
  requiredChampion?: string;
  requiredAlly?: string;
}

export interface DdragonFile<T> {
  data: Record<string, T>;
}

export interface LolChampion {
  id: string;
  name: string;
  title: string;
  icon: string;
  /** Splash art URLs, best first: Data Dragon lacks the centered one for some champions. */
  splashes: string[];
}

export interface LolItem {
  id: string;
  name: string;
  gold: number;
  icon: string;
  /** Two items that share a group cannot be bought together. */
  groups: string[];
}

export interface LolGameData {
  version: string;
  champions: LolChampion[];
  boots: LolItem[];
  legendaries: LolItem[];
}
