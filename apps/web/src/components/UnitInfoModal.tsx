'use client';

import { UNIT_LABELS } from '@trs/shared';
import { abilityDescription, abilityLabel, tr, useGameStore, ABILITY } from '@/lib/gameStore';

export default function UnitInfoModal() {
  const lang = useGameStore((state) => state.lang);
  const engine = useGameStore((state) => state.engine);
  const assets = useGameStore((state) => state.assets);
  const unitInfo = useGameStore((state) => state.unitInfo);

  if (!engine || !assets || !unitInfo?.open) return null;
  const unit = engine.getUnit(unitInfo.unitId);
  if (!unit) return null;

  const data = engine.getUnitData(unit.type);
  const abilities = data?.abilities ?? [];

  return (
    <div className="modalBackdrop" onClick={() => useGameStore.setState({ unitInfo: null })}>
      <div className="panel infoPanel" onClick={(event) => event.stopPropagation()}>
        <h2 className="panelTitle">
          <span
            className="unit-idle-preview"
            style={{ backgroundImage: `url(/assets/images/units/${['blue', 'red', 'green', 'black', 'yellow', 'violet'][unit.faction]}.png)`, backgroundPositionX: `calc(${unit.type} * var(--u) * -1)` }}
          />
          {UNIT_LABELS[lang][unit.type]} · {unit.hp}/{unit.maxHp} HP
        </h2>
        <div className="infoPanelBody">
          <div className="statBlock">
            <div className="expBar">
              <span className="expLabel">{tr(lang, 'experience')}</span>
              <span className="expTrack"><span className="expFill" style={{ width: `${Math.min(100, (unit.exp / (unit.level * 100)) * 100)}%` }} /></span>
              <span className="expValue">{unit.exp}/{unit.level * 100}</span>
            </div>
            <dl className="statGrid">
              <div><dt>{tr(lang, 'lvlShort')}</dt><dd>{unit.level}</dd></div>
              <div><dt>{tr(lang, 'attackMin')}</dt><dd>{(data?.attackMin ?? 0) + unit.level - 1}{unit.attackBonus > 0 ? ` (+${unit.attackBonus})` : ''}</dd></div>
              <div><dt>{tr(lang, 'attackMax')}</dt><dd>{(data?.attackMax ?? 0) + unit.level - 1}{unit.attackBonus > 0 ? ` (+${unit.attackBonus})` : ''}</dd></div>
              <div><dt>{tr(lang, 'defShort')}</dt><dd>{(data?.defence ?? 0) + unit.level - 1}{unit.defenceBonus > 0 ? ` (+${unit.defenceBonus})` : ''}</dd></div>
              <div><dt>{tr(lang, 'moveRange')}</dt><dd>{data?.moveRange ?? 0}</dd></div>
              <div><dt>{tr(lang, 'attackRange')}</dt><dd>{data?.minAttackRange ?? 1}-{data?.maxAttackRange ?? 1}</dd></div>
            </dl>
          </div>
          {abilities.length > 0 && (
            <div className="abilityBlock">
              <h3>{tr(lang, 'unitAbils')}</h3>
              <ul>
                {abilities.map((bit) => (
                  <li key={bit} title={abilityDescription(lang, bit)}>
                    <span className="abilityName">{abilityLabel(lang, bit)}</span>
                    <span className="abilityDesc">{abilityDescription(lang, bit)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="modalControls">
          <button className="menuButton" onClick={() => useGameStore.setState({ unitInfo: null })}>{tr(lang, 'close')}</button>
        </div>
      </div>
    </div>
  );
}
