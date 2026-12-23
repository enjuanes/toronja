import { DdragonChampion, DdragonItem } from '../../core/models/lol.models';
import { toGameData } from '../../core/services/lol.service';
import { BUILD_SIZE, randomBuild } from './lol-random.build';

function rawItem(overrides: Partial<DdragonItem> & { total?: number } = {}): DdragonItem {
  const { total = 3000, ...rest } = overrides;
  return {
    name: 'Objeto',
    description: '',
    image: { full: 'x.png' },
    gold: { total, purchasable: true },
    maps: { '11': true },
    ...rest,
  };
}

function rawChampion(id: string): DdragonChampion {
  return { id, name: id, title: '', image: { full: `${id}.png` } };
}

const spellblade = { description: '<passive>Hoja encantada</passive>' };
const items: Record<string, DdragonItem> = {
  '1001': rawItem({ total: 300, into: ['3006', '3047'] }),
  '3006': rawItem({ total: 1100, from: ['1001'], into: ['3172'] }),
  '3047': rawItem({ total: 1200, from: ['1001'] }),
  '3172': rawItem({ total: 1600, from: ['3006'] }),
  '1055': rawItem({ total: 450 }),
  '3057': rawItem({ total: 1600, into: ['3078'] }),
  '3078': rawItem(spellblade),
  '3100': rawItem(spellblade),
  '3508': rawItem(spellblade),
  '3033': rawItem(),
  '3036': rawItem(),
  '3031': rawItem(),
  '3072': rawItem(),
  '3089': rawItem(),
  '3083': rawItem(),
  // Turns into an item that the shop does not sell.
  '3004': rawItem({ into: ['3042'] }),
  '3042': rawItem({ gold: { total: 3000, purchasable: false } }),
  // Not for Summoner's Rift players in general.
  '323004': rawItem(),
  '3999': rawItem({ maps: { '11': false } }),
  '3998': rawItem({ requiredChampion: 'Gangplank' }),
};
const data = toGameData(
  '1.1.1',
  { Ahri: rawChampion('Ahri'), Cassiopeia: rawChampion('Cassiopeia') },
  items
);
const ids = (list: { id: string }[]) => list.map(({ id }) => id).sort();

describe('LoL random build', () => {
  it('keeps only finished boots and items sold in Summoner’s Rift', () => {
    expect(ids(data.boots)).toEqual(['3006', '3047']);
    expect(ids(data.legendaries)).toEqual(
      ['3004', '3031', '3033', '3036', '3072', '3078', '3083', '3089', '3100', '3508'].sort()
    );
  });

  it('gives six different items that can be bought together', () => {
    for (let i = 0; i < 300; i++) {
      const { champion, items: build } = randomBuild(data);
      const buildIds = ids(build);
      expect(new Set(buildIds).size).toBe(BUILD_SIZE);
      expect(buildIds.filter((id) => ['3078', '3100', '3508'].includes(id)).length).toBeLessThan(2);
      expect(buildIds.filter((id) => ['3033', '3036'].includes(id)).length).toBeLessThan(2);
      const boots = buildIds.filter((id) => ['3006', '3047'].includes(id));
      expect(boots.length).toBe(champion.id === 'Cassiopeia' ? 0 : 1);
    }
  });

  it('never repeats the previous champion', () => {
    for (let i = 0; i < 50; i++) {
      expect(randomBuild(data, 'Ahri').champion.id).toBe('Cassiopeia');
    }
  });
});
