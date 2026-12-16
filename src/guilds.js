'use strict';

/**
 * Canonical definitions for the 3 default Duelist Guilds.
 * Names are placeholders until final lore names are chosen.
 */
const DEFAULT_GUILDS = [
  {
    key: 'orthodox',
    name: 'Gremio Ortodoxo',
    tag: 'ORT',
    style: 'orthodox',
    dojoScene: 'dojo_orthodox',
    dojoName: 'Dojo Ortodoxo',
    dojoWeapon: 'wooden_sword',
    worldWeapon: 'steel_sword',
    description: 'Estilo equilibrado de espada, patadas y combos mixtos. Usa espada de madera en su dojo.',
    stats: { moveSpeedMult: 1.0, parryWindowBonusMs: 0, dodgeStaminaMult: 1.0, swordRangeBonus: 0 },
  },
  {
    key: 'martial',
    name: 'Gremio de Artes Marciales',
    tag: 'MAR',
    style: 'martial',
    dojoScene: 'dojo_martial',
    dojoName: 'Dojo de Artes Marciales',
    dojoWeapon: 'bare_hands',
    worldWeapon: 'bare_hands',
    description: 'Combate a puño limpio: golpes rápidos, patadas, esquives ágiles y alta movilidad. Nunca usa espada.',
    stats: { moveSpeedMult: 1.15, parryWindowBonusMs: 20, dodgeStaminaMult: 0.72, swordRangeBonus: 0 },
  },
  {
    key: 'swordsmen',
    name: 'Gremio de Espadachines',
    tag: 'ESP',
    style: 'swordsmen',
    dojoScene: 'dojo_swordsmen',
    dojoName: 'Dojo de Espadachines',
    dojoWeapon: 'wooden_sword',
    worldWeapon: 'steel_sword',
    description: 'Esgrima pura de precisión: mayor alcance de hoja, cortes pesados y paradas técnicas. Usa espada de madera en su dojo.',
    stats: { moveSpeedMult: 1.02, parryWindowBonusMs: 80, dodgeStaminaMult: 1.0, swordRangeBonus: 4 },
  },
];

const GUILD_BY_KEY = Object.fromEntries(DEFAULT_GUILDS.map((g) => [g.key, g]));
const GUILD_BY_STYLE = Object.fromEntries(DEFAULT_GUILDS.map((g) => [g.style, g]));
const DOJO_SCENES = new Set(DEFAULT_GUILDS.map((g) => g.dojoScene));

function getGuildStyleSpec(style) {
  return GUILD_BY_STYLE[style] || GUILD_BY_STYLE.orthodox;
}

function getWeaponModeForScene(style, sceneId) {
  const spec = getGuildStyleSpec(style);
  if (spec.style === 'martial') return 'bare_hands';
  if (DOJO_SCENES.has(sceneId)) return 'wooden_sword';
  return 'steel_sword';
}

module.exports = {
  DEFAULT_GUILDS,
  GUILD_BY_KEY,
  GUILD_BY_STYLE,
  DOJO_SCENES,
  getGuildStyleSpec,
  getWeaponModeForScene,
};
